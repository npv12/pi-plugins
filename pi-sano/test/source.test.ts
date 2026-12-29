import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import type { Bus } from "../src/data/service.ts";
import { Source } from "../src/data/source.ts";

test("a source asks when its extension is ready, follows changes, and forgets on close", async () => {
  const events = new EventEmitter();
  const bus: Bus = {
    emit: (name, data) => void events.emit(name, data),
    on: (name, handler) => (
      events.on(name, handler),
      () => events.off(name, handler)
    ),
  };
  const source = new Source<string>(bus, "news", () => {});
  source.open();
  assert.equal(source.data, undefined);
  bus.on("news:rpc:get", (raw) =>
    bus.emit(`news:rpc:get:reply:${(raw as { requestId: string }).requestId}`, {
      success: true,
      data: "first",
    })
  );
  bus.emit("news:ready", {});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(source.data, "first");
  bus.emit("news:changed", "second");
  assert.equal(source.data, "second");
  source.close();
  bus.emit("news:changed", "late");
  assert.equal(source.data, undefined);
});

test("a refusal says why, no answer says nothing, and a refresh is asked once at a time", async () => {
  const events = new EventEmitter();
  const bus: Bus = {
    emit: (name, data) => void events.emit(name, data),
    on: (name, handler) => (
      events.on(name, handler),
      () => events.off(name, handler)
    ),
  };
  const source = new Source<string>(bus, "news", () => {});
  source.open();
  source.close();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(source.problem, undefined);
  let asked = 0;
  bus.on("news:rpc:refresh", (raw) => {
    asked++;
    const { requestId } = raw as { requestId: string };
    setImmediate(() =>
      bus.emit(`news:rpc:refresh:reply:${requestId}`, {
        success: false,
        error: "Run npm ci",
      })
    );
  });
  const first = source.refresh("refresh");
  assert.equal(source.busy, true);
  void source.refresh("refresh");
  await first;
  assert.equal(asked, 1);
  assert.equal(source.busy, false);
  assert.equal(source.problem, "Run npm ci");
  source.close();
});
