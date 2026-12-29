/** With the real `caffeinate`, so this needs a Mac. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Caffeinate } from "../src/api.ts";
import piCaffeinate from "../src/index.ts";

/** Loads the plugin, as Pi does again for every session. */
function load() {
	const bus = new EventEmitter();
	piCaffeinate({ events: bus, on() {} } as never);
	return async (operation: string): Promise<boolean> => {
		const channel = `caffeinate:rpc:${operation}`;
		const reply = new Promise<{ data: Caffeinate }>((resolve) => bus.once(`${channel}:reply:1`, resolve));
		bus.emit(channel, { requestId: "1" });
		return (await reply).data.on;
	};
}

const running = () =>
	execFileSync("ps", ["-axo", "command"], { encoding: "utf8" }).includes(`caffeinate -i -w ${process.pid}`);

test("it switches caffeinate on and off, and stays on in the next session", { skip: process.platform !== "darwin" }, async () => {
	const ask = load();
	assert.equal(await ask("get"), false);
	assert.equal(await ask("toggle"), true);
	assert.ok(running());
	const next = load();
	assert.equal(await next("get"), true);
	assert.equal(await next("toggle"), false);
	for (let tries = 0; running() && tries < 50; tries++) await new Promise((resolve) => setTimeout(resolve, 20));
	assert.ok(!running());
});

test("it toggles via PI_CAFFEINATE_STATE_FILE when configured", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-caffeinate-test-"));
	const file = join(dir, "state");
	writeFileSync(file, "0\n", "utf8");
	const prev = process.env.PI_CAFFEINATE_STATE_FILE;
	process.env.PI_CAFFEINATE_STATE_FILE = file;
	try {
		const ask = load();
		assert.equal(await ask("get"), false);
		assert.equal(await ask("toggle"), true);
		assert.equal(readFileSync(file, "utf8").trim(), "1");
		assert.equal(await ask("get"), true);
		assert.equal(await ask("toggle"), false);
		assert.equal(readFileSync(file, "utf8").trim(), "0");
	} finally {
		if (prev === undefined) delete process.env.PI_CAFFEINATE_STATE_FILE;
		else process.env.PI_CAFFEINATE_STATE_FILE = prev;
		rmSync(dir, { recursive: true, force: true });
	}
});
