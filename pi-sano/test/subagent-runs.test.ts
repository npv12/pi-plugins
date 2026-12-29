import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import type { Bus } from "../src/data/service.ts";
import { type Run, Runs } from "../src/integrations/pi-subagents/runs.ts";

const run = (id: string, more: Partial<Run> = {}): Run => ({
  id,
  type: "worker",
  description: id,
  status: "completed",
  startedAt: 1,
  toolUses: 0,
  ...more,
});

/** A bus with someone answering, as pi-subagents would. */
function setup(
  answer: (operation: string, request: Record<string, any>) => unknown
) {
  const events = new EventEmitter();
  const bus: Bus = {
    emit: (name, data) => void events.emit(name, data),
    on: (name, handler) => (
      events.on(name, handler),
      () => events.off(name, handler)
    ),
  };
  for (const operation of ["list", "spawn", "steer", "stop", "get"]) {
    bus.on(`subagents:rpc:${operation}`, (raw) => {
      const request = raw as Record<string, any>;
      bus.emit(
        `subagents:rpc:${operation}:reply:${request.requestId}`,
        answer(operation, request)
      );
    });
  }
  return { events, bus, runs: new Runs(bus, () => {}) };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("runs come from the list and events, without ones another agent owns", async () => {
  const { bus, runs } = setup(() => ({
    success: true,
    data: { agents: [run("a"), run("b", { parentAgentId: "a" })] },
  }));
  runs.open();
  await settle();
  assert.equal(runs.connected, true);
  bus.emit("subagents:completed", run("c", { startedAt: 2 }));
  bus.emit("subagents:completed", run("d", { workflowId: "w" }));
  assert.deepEqual(
    runs.all().map(({ id }) => id),
    ["c", "a"]
  );
  runs.close();
});

test("a refusal reaches the caller", async () => {
  const { runs } = setup(() => ({
    success: false,
    error: "Agent is not running",
  }));
  await assert.rejects(runs.steer("a", "hi"), /not running/);
});

test("closing stops listening, forgets runs and ends open questions", async () => {
  const { events, runs } = setup(() => ({
    success: true,
    data: { agents: [run("a", { status: "running" })] },
  }));
  const before = events.eventNames().length;
  runs.open();
  await settle();
  runs.close();
  assert.equal(events.eventNames().length, before);
  assert.equal(runs.all().length, 0);

  const silent = new EventEmitter();
  const lonely = new Runs(
    {
      emit: () => {},
      on: (name, handler) => (
        silent.on(name, handler),
        () => silent.off(name, handler)
      ),
    },
    () => {}
  );
  const asked = assert.rejects(lonely.steer("a", "hi"), /closed/);
  lonely.close();
  await asked;
  assert.equal(silent.eventNames().length, 0);
});

test("runs from before a restart are remembered as finished, until the live one is known", async () => {
  const { bus, runs } = setup(() => ({ success: true, data: { agents: [] } }));
  runs.remember(run("a", { status: "running" }));
  assert.equal(runs.get("a")!.status, "stopped");
  runs.remember(run("a", { status: "completed", completedAt: 5 }));
  assert.equal(runs.get("a")!.status, "completed");
  runs.open();
  bus.emit("subagents:started", run("b", { status: "running" }));
  runs.remember(run("b", { status: "completed" }));
  assert.equal(runs.get("b")!.status, "running");
  runs.close();
});
