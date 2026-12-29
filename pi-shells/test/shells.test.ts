/** The plugin in a made-up Pi, running real commands. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test, { mock } from "node:test";
import type { Shell, Shells } from "../src/api.ts";
import piShells from "../src/index.ts";
import { MOVE_AFTER } from "../src/shells.ts";

type Message = { customType: string; content: string; details: Shell };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(ready: () => unknown): Promise<void> {
	for (let tries = 0; !ready(); tries++) {
		if (tries > 200) throw new Error("It never happened.");
		await wait(20);
	}
}

function start({ mode = "tui", branch = [] as object[] } = {}) {
	const bus = new EventEmitter();
	const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
	const sent: Array<{ message: Message; options: { triggerTurn: boolean } }> = [];
	let tool!: { execute: (...args: unknown[]) => Promise<{ content: Array<{ text: string }>; structuredContent: unknown }> };
	let moveAll!: () => void;
	const ctx = { mode, cwd: "/tmp", sessionManager: { getBranch: () => branch, getSessionId: () => "s1", getSessionFile: () => undefined } };
	piShells({
		events: bus,
		on: (event: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(event, handler),
		getSettings: () => ({}),
		registerTool: (it: typeof tool) => void (tool = it),
		registerShortcut: (_key: string, { handler }: { handler: () => void }) => void (moveAll = handler),
		sendMessage: (message: Message, options: { triggerTurn: boolean }) => sent.push({ message, options }),
	} as never);
	const fire = (event: string, data: object = {}) => handlers.get(event)!(data, ctx);
	fire("session_start");
	const ask = async (operation: string, request: object = {}): Promise<Shell[]> => {
		const channel = `shells:rpc:${operation}`;
		const reply = new Promise<{ data: Shells }>((resolve) => bus.once(`${channel}:reply:1`, resolve));
		bus.emit(channel, { requestId: "1", ...request });
		return (await reply).data.shells;
	};
	const run = (command: string, signal?: AbortSignal) => tool.execute(command, { command }, signal, undefined, ctx);
	return { sent, fire, ask, run, moveAll: () => moveAll() };
}

test("a quick command is Pi's own", async () => {
	const pi = start();
	const { content, structuredContent } = await pi.run("echo hello");
	assert.equal(content[0]!.text.trim(), "hello");
	assert.equal((structuredContent as { exit_code: number }).exit_code, 0);
	assert.deepEqual(await pi.ask("get"), []);
	assert.equal(pi.sent.length, 0);
});

test("a moved command carries on, and the agent gets its result", async () => {
	const pi = start();
	const agent = new AbortController();
	const running = pi.run("echo first; sleep 0.6; echo last", agent.signal);
	await wait(250);
	pi.moveAll();
	const { content, structuredContent } = await running;
	assert.match(content[0]!.text, /^Still running[^]+Output so far:\nfirst/);
	assert.equal((structuredContent as { status: string }).status, "running");
	agent.abort(); // Esc does not reach it any more.
	assert.equal((await pi.ask("get"))[0]!.status, "running");
	await until(() => pi.sent.length);
	const { message, options } = pi.sent[0]!;
	assert.match(message.content, /^Background command finished: echo first[^]+first\nlast/);
	assert.equal(options.triggerTurn, true);
	const [shell] = await pi.ask("get");
	assert.equal(shell!.status, "completed");
	assert.ok(shell!.completedAt! - shell!.startedAt >= 600);
});

test("a command moves by itself after two minutes", async () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		const pi = start();
		const running = pi.run("sleep 5");
		mock.timers.tick(MOVE_AFTER - 1);
		assert.deepEqual(await pi.ask("get"), []);
		mock.timers.tick(1);
		await running;
		assert.equal((await pi.ask("get")).length, 1);
		pi.fire("session_shutdown");
	} finally {
		mock.timers.reset();
	}
});

test("failing and being stopped are told apart", async () => {
	const pi = start();
	const commands = ["sleep 0.3; exit 3", "sleep 5"];
	const running = commands.map((command) => pi.run(command));
	await wait(100);
	pi.moveAll();
	await Promise.all(running);
	await pi.ask("stop", { id: "sleep 5" });
	await until(() => pi.sent.length === 2);
	assert.deepEqual(
		pi.sent.map(({ message: { details }, options }) => [details.command, details.status, options.triggerTurn]).sort(),
		[
			["sleep 0.3; exit 3", "error", true],
			["sleep 5", "stopped", false],
		],
	);
});

test("a message that Esc dropped is sent again, without starting a run", async () => {
	const pi = start();
	const running = pi.run("sleep 0.2");
	pi.moveAll();
	await running;
	await until(() => pi.sent.length);
	pi.fire("agent_settled");
	assert.equal(pi.sent.length, 2);
	assert.equal(pi.sent[1]!.options.triggerTurn, false);
	pi.fire("message_start", { message: { role: "custom", ...pi.sent[1]!.message } });
	pi.fire("agent_settled");
	assert.equal(pi.sent.length, 2);
});

test("closing stops them quietly, and Esc still stops what is waited for", async () => {
	const pi = start();
	const moved = pi.run("sleep 30.123");
	pi.moveAll();
	await moved;
	const agent = new AbortController();
	const waited = pi.run("sleep 30.456", agent.signal);
	await wait(100);
	agent.abort();
	await assert.rejects(waited, /aborted/);
	pi.fire("session_shutdown");
	await wait(200);
	assert.equal(pi.sent.length, 0);
	const { stdout } = await import("node:child_process").then(({ spawnSync }) => spawnSync("ps", ["-axo", "command"], { encoding: "utf8" }));
	assert.doesNotMatch(stdout, /^sleep 30\.(123|456)$/m);
});

test("subagents wait, and ended ones are remembered with the session", async () => {
	const child = start({ mode: "print" });
	const running = child.run("sleep 0.2; echo done");
	child.moveAll();
	assert.match((await running).content[0]!.text, /^done/);
	const details = { id: "1", command: "make", status: "completed", startedAt: 1, completedAt: 2, output: "" };
	const pi = start({ branch: [{ type: "custom_message", customType: "shell-ended", details }] });
	assert.deepEqual(await pi.ask("get"), [details]);
});
