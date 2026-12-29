/** The plugin in a made-up Pi, with a made-up model: what it answers, saves and asks. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, beforeEach } from "node:test";
import { setTimeout } from "node:timers/promises";
import type { Recap } from "../src/api.ts";
import piRecap from "../src/index.ts";
import { EVERY_CHARS } from "../src/recaps.ts";

/** Pi's folder, so that your own pi-recap.json is not read. */
const dir = mkdtempSync(join(tmpdir(), "pi-recap-"));
process.env.PI_CODING_AGENT_DIR = dir;
const settings = join(dir, "pi-recap.json");
beforeEach(() => rmSync(settings, { force: true }));
after(() => rmSync(dir, { recursive: true }));

const says = (text: string) => ({ stopReason: "stop", content: [{ type: "text", text }] });
const fails = (errorMessage: string) => ({ stopReason: "error", errorMessage, content: [] });

function start(replies: object[] = [], branch: Array<Record<string, unknown>> = []) {
	const bus = new EventEmitter();
	const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
	const heard: Array<[event: string, data: unknown]> = [];
	for (const event of ["ready", "changed"]) bus.on(`recap:${event}`, (data) => heard.push([event, data]));
	const calls: Array<{ model: string; reasoning?: string; sessionId: string }> = [];
	const add = (entry: object) => void branch.push({ id: `${branch.length + 1}`, timestamp: "2026-01-01T00:00:00Z", ...entry });
	piRecap({
		events: { emit: (channel: string, data: unknown) => bus.emit(channel, data), on: (channel: string, handler: (data: unknown) => void) => bus.on(channel, handler) },
		on: (event: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(event, handler),
		appendEntry: (customType: string, data: unknown) => add({ type: "custom", customType, data }),
	} as never);
	const session = {
		sessionManager: { getBranch: () => branch, getSessionId: () => "s1" },
		modelRegistry: {
			find: (provider: string, id: string) => (provider === "gone" ? undefined : { provider, id }),
			streamSimple: ({ provider, id }: { provider: string; id: string }, _context: unknown, { reasoning, sessionId }: { reasoning?: string; sessionId: string }) => {
				calls.push({ model: `${provider}/${id}`, reasoning, sessionId });
				return { result: async () => replies.shift() };
			},
		},
	};
	const fire = async (event: string, data: object = {}) => {
		handlers.get(event)!(data, session);
		await setTimeout(5);
	};
	return {
		branch,
		calls,
		heard,
		fire,
		latest: () => heard.at(-1)![1] as Recap,
		/** One step of the agent. */
		async work(text: string): Promise<void> {
			const message = { role: "assistant", content: [{ type: "text", text }] };
			await fire("message_end", { message });
			add({ type: "message", message });
			await fire("turn_end");
		},
		/** Undefined when nothing answers. */
		async ask(operation: string): Promise<Recap | undefined> {
			let reply: { data: Recap } | undefined;
			bus.once(`recap:rpc:${operation}:reply:1`, (data) => (reply = data));
			bus.emit(`recap:rpc:${operation}`, { requestId: "1" });
			await setTimeout(5);
			return reply?.data;
		},
	};
}

test("questions are answered only while a session is open", async () => {
	const pi = start();
	assert.equal(await pi.ask("get"), undefined);
	await pi.fire("session_start");
	assert.deepEqual(pi.heard, [["ready", {}]]);
	assert.deepEqual(await pi.ask("get"), { text: undefined, writing: false, problem: undefined, history: [] });
	await pi.fire("session_shutdown");
	assert.equal(await pi.ask("get"), undefined);
});

test("the model is called by itself only after someone asked for the recap", async () => {
	const pi = start([says("Did it.")]);
	await pi.fire("session_start");
	await pi.work("x".repeat(EVERY_CHARS));
	assert.equal(pi.calls.length, 0);
	await pi.ask("get");
	await pi.work("y");
	assert.deepEqual(pi.calls, [{ model: "opencode-go/hy4-flash", reasoning: undefined, sessionId: "s1" }]);
	assert.equal(pi.latest().text, "Did it.");
	assert.deepEqual(pi.branch.at(-1)!.data, { text: "Did it.", through: "2" });
});

test("recaps are back when the session is opened again", async () => {
	const first = start([says("One."), says("Two.")]);
	await first.fire("session_start");
	await first.work("a");
	assert.equal((await first.ask("generate"))!.writing, true);
	await first.work("b");
	await first.ask("generate");

	const again = start([], first.branch);
	await again.fire("session_start");
	const { text, history } = (await again.ask("get"))!;
	assert.equal(text, "Two.");
	assert.deepEqual(history.map(({ text }) => text), ["One.", "Two."]);
	assert.equal(again.calls.length, 0);
});

test("another branch has its own recaps", async () => {
	const pi = start([says("One.")]);
	await pi.fire("session_start");
	await pi.work("a");
	await pi.ask("generate");
	pi.branch.length = 0;
	await pi.fire("session_tree");
	assert.deepEqual([pi.latest().text, pi.latest().history], [undefined, []]);
});

test("your own model is used, and a change needs no reload", async () => {
	const pi = start([says("One.")]);
	await pi.fire("session_start");
	await pi.work("a");
	writeFileSync(settings, '{ "model": "anthropic/claude-haiku-4-5#low" }');
	await pi.ask("generate");
	assert.deepEqual(pi.calls, [{ model: "anthropic/claude-haiku-4-5", reasoning: "low", sessionId: "s1" }]);

	writeFileSync(settings, '{ "model": "gone/model" }');
	await pi.ask("generate");
	assert.equal(pi.latest().problem, "Model unavailable: gone/model");
	assert.equal(pi.latest().text, "One.");
});

test("a temporary failure is tried again, others say what the provider said", async () => {
	const pi = start([fails("503 service unavailable"), says("One."), fails('401 {"error":{"message":"Bad \\"key\\""}}')]);
	await pi.fire("session_start");
	await pi.work("a");
	await pi.ask("generate");
	await setTimeout(1_500); // The first retry waits a second.
	assert.equal(pi.calls.length, 2);
	assert.equal(pi.latest().text, "One.");

	await pi.ask("generate");
	assert.equal(pi.calls.length, 3);
	assert.equal(pi.latest().problem, 'Bad "key"');
});
