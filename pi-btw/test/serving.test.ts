import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { serve, type Bus } from "../src/serve.ts";

function makeBus(): Bus {
	const emitter = new EventEmitter();
	return {
		emit: (channel, data) => void emitter.emit(channel, data),
		on: (channel, handler) => {
			emitter.on(channel, handler);
			return () => void emitter.off(channel, handler);
		},
	};
}

test("serve answers RPC requests and reports errors", async () => {
	const bus = makeBus();
	serve(bus, "btw:rpc:ping", ({ fail }) => {
		if (fail) throw new Error("boom");
		return Promise.resolve({ ok: true });
	});

	let reply1: unknown;
	let reply2: unknown;
	bus.on("btw:rpc:ping:reply:1", (raw) => (reply1 = raw));
	bus.on("btw:rpc:ping:reply:2", (raw) => (reply2 = raw));
	bus.emit("btw:rpc:ping", { requestId: "1" });
	bus.emit("btw:rpc:ping", { requestId: "2", fail: true });
	await new Promise((resolve) => setImmediate(resolve));

	assert.deepEqual(reply1, { success: true, data: { ok: true } });
	assert.deepEqual(reply2, { success: false, error: "boom" });
});
