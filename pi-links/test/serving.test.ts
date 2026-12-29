/** The plugin in a made-up Pi: what it answers, and when it speaks up. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import type { Links } from "../src/api.ts";
import piLinks from "../src/index.ts";

const PULL = "https://github.com/o/app/pull/1";
const TICKET = "https://linear.app/t/issue/ENG-7";

function start() {
	const bus = new EventEmitter();
	const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
	const branch: object[] = [];
	const asked: string[] = [];
	const heard: Array<[event: string, data: unknown]> = [];
	for (const event of ["ready", "changed"]) bus.on(`links:${event}`, (data) => heard.push([event, data]));
	piLinks({
		events: { emit: (channel: string, data: unknown) => bus.emit(channel, data), on: (channel: string, handler: (data: unknown) => void) => bus.on(channel, handler) },
		on: (event: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(event, handler),
		exec: async (_command: string, args: string[]) => {
			asked.push(args[2]!);
			return { code: 0, stdout: '{"title":"Fix","state":"OPEN"}' };
		},
	} as never);
	const session = { cwd: "/w", sessionManager: { getBranch: () => branch } };
	return {
		asked,
		heard,
		say: (content: string) => void branch.push({ type: "message", message: { role: "user", content } }),
		/** Fires, then waits for what follows from it. */
		async fire(event: string): Promise<void> {
			handlers.get(event)!({}, session);
			await setTimeout(5);
		},
		/** Undefined when nothing answers. */
		async ask(): Promise<Links | undefined> {
			let reply: { data: Links } | undefined;
			bus.once("links:rpc:get:reply:1", (data) => (reply = data));
			bus.emit("links:rpc:get", { requestId: "1" });
			await setTimeout(5);
			return reply?.data;
		},
	};
}

test("questions are answered only while a session is open", async () => {
	const pi = start();
	assert.equal(await pi.ask(), undefined);
	await pi.fire("session_start");
	assert.deepEqual(pi.heard, [["ready", {}]]);
	assert.deepEqual(await pi.ask(), { links: [] });
	await pi.fire("session_shutdown");
	assert.equal(await pi.ask(), undefined);
});

test("GitHub is not asked until someone wants the links", async () => {
	const pi = start();
	pi.say(PULL);
	await pi.fire("session_start");
	await pi.fire("message_end");
	assert.deepEqual(pi.asked, []);
	assert.equal(pi.heard.length, 1);
});

test("the answer comes at once, and the title follows", async () => {
	const pi = start();
	pi.say(PULL);
	await pi.fire("session_start");
	const link = { service: "github", url: PULL, label: "app #1" };
	assert.deepEqual(await pi.ask(), { links: [link] });
	assert.deepEqual(pi.heard[1], ["changed", { links: [{ ...link, title: "Fix", state: "open" }] }]);
	assert.deepEqual(pi.asked, [PULL]);
});

test("only a new link is told, not every message", async () => {
	const pi = start();
	await pi.fire("session_start");
	await pi.ask();
	pi.say(TICKET);
	await pi.fire("message_end");
	pi.say("Thanks");
	await pi.fire("message_end");
	await pi.fire("agent_settled");
	assert.deepEqual(pi.heard.slice(1).map(([, data]) => (data as Links).links.map(({ label }) => label)), [["ENG-7"]]);
});
