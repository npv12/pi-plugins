/** The plugin in a made-up Pi: what it answers, and when it speaks up. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { setImmediate, setTimeout } from "node:timers/promises";
import type { Context, Part } from "../src/api.ts";
import piContext from "../src/index.ts";

type Reply = { success: boolean; data?: unknown; error?: string };

const PROMPT = '<project_context>\n<project_instructions path="/w/AGENTS.md">\nBe kind.\n</project_instructions>\n</project_context>';

function start() {
	const bus = new EventEmitter();
	const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
	const branch: object[] = [];
	const heard: Array<[event: string, data: unknown]> = [];
	for (const event of ["ready", "changed"]) bus.on(`context:${event}`, (data) => heard.push([event, data]));
	const tools = [
		{ name: "read", description: "Read", parameters: {} },
		{ name: "off", description: "Not active", parameters: {} },
		{ name: "secret", description: "Hidden", parameters: {}, exposure: "hidden" },
	];
	piContext({
		events: { emit: (channel: string, data: unknown) => bus.emit(channel, data), on: (channel: string, handler: (data: unknown) => void) => bus.on(channel, handler) },
		on: (event: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(event, handler),
		getActiveTools: () => ["read", "secret"],
		getAllTools: () => tools,
	} as never);
	const session = {
		cwd: "/w",
		getSystemPrompt: () => PROMPT,
		getContextUsage: () => ({ tokens: 500 }),
		sessionManager: { getBranch: () => branch, buildSessionProjection: () => ({ messages: [{ role: "user", content: "Hi" }] }) },
	};
	return {
		branch,
		heard,
		fire: (event: string) => handlers.get(event)!({}, session),
		/** Undefined when nothing answers. */
		async ask(operation: string, request = {}): Promise<Reply | undefined> {
			let reply: Reply | undefined;
			bus.once(`context:rpc:${operation}:reply:1`, (data) => (reply = data));
			bus.emit(`context:rpc:${operation}`, { requestId: "1", ...request });
			await setImmediate();
			return reply;
		},
	};
}

test("questions are answered only while a session is open", async () => {
	const pi = start();
	assert.equal(await pi.ask("get"), undefined);
	pi.fire("session_start");
	assert.deepEqual(pi.heard, [["ready", {}]]);
	assert.equal((await pi.ask("get"))?.success, true);
	pi.fire("session_shutdown");
	assert.equal(await pi.ask("get"), undefined);
});

test("instruction files are named, and their text comes when asked for", async () => {
	const pi = start();
	pi.fire("session_start");
	assert.deepEqual(((await pi.ask("get"))!.data as Context).instructions, ["AGENTS.md"]);
	assert.deepEqual(await pi.ask("instruction", { path: "AGENTS.md" }), { success: true, data: "Be kind." });
	assert.deepEqual(await pi.ask("instruction", { path: "/etc/passwd" }), { success: false, error: "/etc/passwd is not among the instructions." });
});

test("only tools the model is told about take up context", async () => {
	const pi = start();
	pi.fire("session_start");
	const parts = (await pi.ask("parts"))!.data as Part[];
	assert.deepEqual(parts.find(({ kind }) => kind === "tools")!.pieces.map(({ name }) => name), ["read"]);
	assert.equal(Math.round(parts.reduce((sum, { tokens }) => sum + tokens, 0)), 500);
});

test("changes are told once someone has asked, with the message that caused them", async () => {
	const pi = start();
	pi.fire("session_start");
	pi.fire("agent_settled");
	assert.equal(pi.heard.length, 1);

	await pi.ask("get");
	pi.fire("message_end");
	// Pi writes the entry after the event.
	pi.branch.push({ type: "message", message: { role: "assistant", usage: { output: 7 } } });
	await setTimeout(5);
	assert.equal((pi.heard[1]![1] as Context).usage.output, 7);

	pi.branch.push({ type: "compaction" });
	pi.fire("session_compact");
	assert.equal((pi.heard[2]![1] as Context).compactions, 1);
});

test("a new session starts unwatched", async () => {
	const pi = start();
	pi.fire("session_start");
	await pi.ask("get");
	pi.fire("session_start");
	pi.fire("session_tree");
	assert.deepEqual(pi.heard.map(([event]) => event), ["ready", "ready"]);
});
