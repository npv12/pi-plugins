/** The plugin in a made-up Pi that is signed in nowhere, so no provider is asked. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import piQuota from "../src/index.ts";

function start() {
	const bus = new EventEmitter();
	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const heard: string[] = [];
	bus.on("quota:ready", () => heard.push("ready"));
	const asked = { providers: 0 };
	piQuota({
		events: { emit: (channel: string, data: unknown) => bus.emit(channel, data), on: (channel: string, handler: (data: unknown) => void) => bus.on(channel, handler) },
		on: (event: string, handler: (event: unknown, ctx: unknown) => unknown) => handlers.set(event, handler),
	} as never);
	const getAvailable = () => {
		asked.providers++;
		return [];
	};
	const session = { cwd: "/", model: undefined, modelRegistry: { getAvailable, getApiKeyForProvider: async () => undefined } };
	return {
		heard,
		asked,
		fire: (event: string) => handlers.get(event)!({}, session),
		/** Undefined when nothing answers. */
		async ask(operation: string, wait = 2_000): Promise<unknown> {
			const reply = new Promise((resolve) => bus.once(`quota:rpc:${operation}:reply:1`, resolve));
			bus.emit(`quota:rpc:${operation}`, { requestId: "1" });
			return Promise.race([reply, setTimeout(wait, undefined, { ref: false })]);
		},
	};
}

test("questions are answered only while a session is open", async () => {
	const pi = start();
	assert.equal(await pi.ask("get", 50), undefined);
	pi.fire("session_start");
	assert.deepEqual(pi.heard, ["ready"]);
	assert.deepEqual(await pi.ask("get"), { success: true, data: { providers: [] } });
	assert.deepEqual(await pi.ask("refresh"), { success: true, data: { providers: [] } });
	pi.fire("session_shutdown");
	assert.equal(await pi.ask("get", 50), undefined);
});

test("no provider is looked at until someone asks", async () => {
	const pi = start();
	pi.fire("session_start");
	pi.fire("agent_end");
	pi.fire("model_select");
	await setTimeout(50);
	assert.equal(pi.asked.providers, 0);
	await pi.ask("get");
	assert.ok(pi.asked.providers > 0);
	pi.fire("session_shutdown");
});

test("Pi is not kept waiting when a session ends", async () => {
	const pi = start();
	pi.fire("session_start");
	await pi.ask("get");
	assert.equal(pi.fire("session_shutdown"), undefined);
	assert.equal(pi.fire("session_start"), undefined);
	assert.deepEqual(await pi.ask("get"), { success: true, data: { providers: [] } });
	pi.fire("session_shutdown");
});
