import assert from "node:assert/strict";
import test from "node:test";
import type { Btw } from "../src/api.ts";
import type { TurnRequest, TurnResult } from "../src/model.ts";
import { parseModel } from "../src/parse-model.ts";
import { BtwThread, type SavedBtw } from "../src/thread.ts";
import { snapshotOf, type Entry } from "../src/transcript.ts";

const settle = () => new Promise((resolve) => setImmediate(resolve));

function setup(saved?: SavedBtw, entries: Entry[] = []) {
	const state = {
		now: 1000,
		updates: [] as Btw[],
		saves: [] as SavedBtw[],
		calls: [] as Array<{
			request: TurnRequest;
			resolve: (result: TurnResult) => void;
			reject: (error: Error) => void;
		}>,
	};
	const thread = new BtwThread(
		{
			entries: () => entries,
			runTurn: (request) =>
				new Promise((resolve, reject) => {
					state.calls.push({ request, resolve, reject });
				}),
			save: (data) => void state.saves.push(data),
			changed: (btw) => void state.updates.push(btw),
			now: () => state.now,
		},
		saved,
	);
	return { state, thread };
}

test("snapshotOf keeps user requests, assistant text, tool calls, and compact tool results", () => {
	const entries: Entry[] = [
		{ type: "message", id: "1", message: { role: "user", content: [{ type: "text", text: "Fix login" }] } },
		{
			type: "message",
			id: "2",
			message: {
				role: "assistant",
				content: [
					{ type: "toolCall", name: "read", arguments: { path: "auth.ts" } },
					{ type: "text", text: "Checking auth.ts" },
				],
			},
		},
		{ type: "message", id: "3", message: { role: "toolResult", toolName: "read", content: [{ type: "text", text: "export const ok = true;" }] } },
		{ type: "compaction", id: "4", summary: "Earlier work" },
		{ type: "custom", id: "5" },
	];
	const snap = snapshotOf(entries);
	assert.match(snap, /User: Fix login/);
	assert.match(snap, /Tool call: read: \{"path":"auth\.ts"\}/);
	assert.match(snap, /Tool result \(read\): export const ok = true;/);
	assert.match(snap, /Summary of earlier work: Earlier work/);
});

test("multi-turn follow-ups carry previous turns, stream text/tools, and accumulate tokens", async () => {
	const entries: Entry[] = [
		{ type: "message", id: "1", message: { role: "user", content: "Working on auth" } },
	];
	const { state, thread } = setup(undefined, entries);

	thread.ask("Where is login?");
	assert.equal(thread.state.status, "running");
	assert.equal(thread.state.mode, "context");
	assert.equal(state.calls.length, 1);
	assert.match(state.calls[0]!.request.contextSnapshot, /Working on auth/);
	assert.equal(state.calls[0]!.request.messages.length, 1);

	state.calls[0]!.request.onModel("fireworks/kimi-k3");
	state.calls[0]!.request.onToolStart({ id: "t1", name: "grep", arguments: { pattern: "login" }, status: "running" });
	assert.equal(thread.state.messages[1]?.tools?.[0]?.status, "running");

	state.calls[0]!.request.onToolEnd("t1", "src/auth.ts:12", false);
	state.calls[0]!.request.onText("It is in src/auth.ts:12.");

	const turn1Messages = [
		...state.calls[0]!.request.messages,
		{ role: "assistant" as const, content: [{ type: "text" as const, text: "It is in src/auth.ts:12." }] } as never,
	];
	state.calls[0]!.resolve({
		messages: turn1Messages,
		text: "It is in src/auth.ts:12.",
		thinking: "",
		tokens: 150,
		aborted: false,
	});
	await settle();

	assert.equal(thread.state.status, "idle");
	assert.equal(thread.state.tokens, 150);
	assert.equal(thread.state.messages.length, 2);
	assert.equal(thread.state.messages[1]?.text, "It is in src/auth.ts:12.");
	assert.equal(thread.state.messages[1]?.tools?.[0]?.status, "done");

	// Follow-up turn inherits the full prior LLM messages!
	state.now = 2000;
	thread.ask("And what headers does it require?");
	assert.equal(state.calls.length, 2);
	assert.equal(state.calls[1]!.request.messages.length, 3);
	assert.equal(state.calls[1]!.request.messages[2]?.role, "user");

	state.calls[1]!.resolve({
		messages: [
			...state.calls[1]!.request.messages,
			{ role: "assistant" as const, content: [{ type: "text" as const, text: "Authorization Bearer." }] } as never,
		],
		text: "Authorization Bearer.",
		thinking: "",
		tokens: 90,
		aborted: false,
	});
	await settle();

	assert.equal(thread.state.tokens, 240);
	assert.equal(thread.state.messages.length, 4);
	assert.match(thread.formatInjection("last"), /Q: And what headers.*\n\nA: Authorization Bearer\./);
	assert.match(thread.formatInjection("thread"), /Q1: Where is login\?[\s\S]*Q2: And what headers/);
});

test("stop preserves partial streamed answer and allows follow-ups", async () => {
	const { state, thread } = setup();
	thread.ask("Explain caching");
	state.calls[0]!.request.onText("Caching works by");
	thread.stop();
	assert.equal(state.calls[0]!.request.signal.aborted, true);
	state.calls[0]!.resolve({
		messages: state.calls[0]!.request.messages,
		text: "Caching works by",
		thinking: "",
		tokens: 40,
		aborted: true,
	});
	await settle();

	assert.equal(thread.state.status, "idle");
	assert.equal(thread.state.messages[1]?.text, "Caching works by");

	// Follow-up still works after abort!
	thread.ask("Keep going");
	assert.equal(state.calls.length, 2);
	assert.equal(state.calls[1]!.request.messages.length, 3);
});

test("tangent mode omits main session context and fresh resets the thread", async () => {
	const entries: Entry[] = [
		{ type: "message", id: "1", message: { role: "user", content: "Secret main task" } },
	];
	const { state, thread } = setup(undefined, entries);
	thread.ask("Unrelated math", { mode: "tangent", fresh: true });
	assert.equal(thread.state.mode, "tangent");
	assert.equal(state.calls[0]!.request.contextSnapshot, "");

	state.calls[0]!.resolve({
		messages: state.calls[0]!.request.messages,
		text: "42",
		thinking: "",
		tokens: 10,
		aborted: false,
	});
	await settle();

	thread.ask("Back to main", { mode: "context", fresh: true });
	assert.equal(thread.state.mode, "context");
	assert.equal(thread.state.messages.length, 2);
	assert.match(state.calls[1]!.request.contextSnapshot, /Secret main task/);
});

test("rehydrating saved state supports follow-ups after reload", () => {
	const saved: SavedBtw = {
		mode: "context",
		model: "openai-codex/gpt-6.3-astra",
		tokens: 200,
		contextSnapshot: "User: hi",
		messages: [
			{ role: "user", text: "First question", at: 1 },
			{ role: "assistant", text: "First answer", at: 2 },
		],
	};
	const { state, thread } = setup(saved);
	thread.ask("Follow-up after reload");
	assert.equal(state.calls[0]!.request.messages.length, 3);
});

test("errors keep prior turns and report the failure cleanly", async () => {
	const { state, thread } = setup();
	thread.ask("Will fail");
	state.calls[0]!.reject(new Error("Rate limited"));
	await settle();
	assert.equal(thread.state.status, "error");
	assert.equal(thread.state.problem, "Rate limited");
	assert.equal(thread.state.messages.length, 1);
});

test("parseModel validates provider/id#thinking", () => {
	assert.deepEqual(parseModel("fireworks/accounts/fireworks/models/kimi-k3#low"), {
		provider: "fireworks",
		id: "accounts/fireworks/models/kimi-k3",
		thinking: "low",
	});
	assert.throws(() => parseModel("invalid"), /Invalid btw model/);
});
