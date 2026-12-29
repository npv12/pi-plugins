/** The plugin in a made-up Pi: what it answers, and when it runs Git. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { setImmediate, setTimeout } from "node:timers/promises";
import type { Git } from "../src/api.ts";
import piGit from "../src/index.ts";

/** Longer than the plugin waits for a burst to end. */
const BURST = 250;

function start() {
	const bus = new EventEmitter();
	const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
	const heard: Array<[event: string, data: unknown]> = [];
	for (const event of ["ready", "changed"]) bus.on(`git:${event}`, (data) => heard.push([event, data]));
	const repository = { status: "## main\0", checks: 0 };
	piGit({
		events: { emit: (channel: string, data: unknown) => bus.emit(channel, data), on: (channel: string, handler: (data: unknown) => void) => bus.on(channel, handler) },
		on: (event: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(event, handler),
		exec: async (_command: string, args: string[]) => {
			if (!args.includes("status")) return { code: 0, stdout: args.includes("diff") ? "the diff" : "", stderr: "" };
			repository.checks++;
			return { code: 0, stdout: repository.status, stderr: "" };
		},
	} as never);
	return {
		heard,
		repository,
		fire: (event: string) => handlers.get(event)!({}, { cwd: "/w" }),
		/** Undefined when nothing answers. */
		async ask(operation: string, request = {}): Promise<unknown> {
			let reply: unknown;
			bus.once(`git:rpc:${operation}:reply:1`, (data) => (reply = data));
			bus.emit(`git:rpc:${operation}`, { requestId: "1", ...request });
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
	assert.deepEqual(await pi.ask("get"), { success: true, data: { repository: { branch: "main", files: [], github: undefined } } });
	assert.deepEqual(await pi.ask("diff", { file: { path: "a.ts", state: "modified" } }), { success: true, data: "the diff" });
	pi.fire("session_shutdown");
	assert.equal(await pi.ask("get"), undefined);
});

test("Git does not run until someone asks", async () => {
	const pi = start();
	pi.fire("session_start");
	pi.fire("tool_execution_end");
	await setTimeout(BURST);
	assert.equal(pi.repository.checks, 0);
});

test("a burst of tool calls is one check, and only a change is told", async () => {
	const pi = start();
	pi.fire("session_start");
	await pi.ask("get");
	for (let call = 0; call < 5; call++) pi.fire("tool_execution_end");
	await setTimeout(BURST);
	assert.equal(pi.repository.checks, 2);
	assert.equal(pi.heard.length, 1);

	pi.repository.status = "## main\0?? a.ts\0";
	pi.fire("agent_settled");
	await setTimeout(BURST);
	assert.deepEqual((pi.heard[1]![1] as Git).repository!.files, [{ path: "a.ts", state: "new" }]);
});

test("a check that was waiting ends with the session", async () => {
	const pi = start();
	pi.fire("session_start");
	await pi.ask("get");
	pi.fire("tool_execution_end");
	pi.fire("session_shutdown");
	await setTimeout(BURST);
	assert.equal(pi.repository.checks, 1);
});
