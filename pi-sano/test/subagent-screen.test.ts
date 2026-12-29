import assert from "node:assert/strict";
import test from "node:test";

import { openApp } from "./fake-app.ts";

const settle = () => new Promise((resolve) => setImmediate(resolve));
const MANAGER = Symbol.for("pi-subagents:manager");

test("a subagent can be read, steered, and stopped with two presses", async () => {
  const run = {
    id: "a",
    type: "worker",
    description: "Count files",
    status: "running",
    startedAt: Date.now(),
    toolUses: 2,
  };
  const messages: object[] = [
    { role: "user", content: "Count them" },
    {
      role: "assistant",
      content: ["one", "two"].map((id) => ({
        type: "toolCall",
        id,
        name: "bash",
        arguments: { command: `ls ${id}` },
      })),
    },
    {
      role: "toolResult",
      toolCallId: "one",
      content: [{ type: "text", text: "9 files" }],
    },
  ];
  const globals = globalThis as Record<symbol, unknown>;
  globals[MANAGER] = { getRecord: () => ({ session: { messages } }) };
  const app = openApp({
    served: {
      "subagents:rpc:list": { agents: [run] },
      "subagents:rpc:steer": {},
      "subagents:rpc:stop": { settled: true },
    },
  });
  const asked = () => app.requests.slice(1);
  try {
    await settle();
    app.click("Count files");
    await settle();
    const text = () => app.dialog()!;
    assert.match(text(), /‹ Back {3}Count files +running +\d+s +2 calls +Stop/);
    assert.match(text(), /│ Count them/);
    assert.match(text(), /▸ Ran 2 commands/);

    const line = text()
      .split("\n")
      .findIndex((each) => each.includes("Ran 2 commands"));
    app.clickDialog(5, line);
    assert.match(text(), /▸ bash ls one\s+▸ bash ls two {2}running/);
    app.clickDialog(5, line + 1);
    assert.match(text(), /Done\s+9 files/);

    for (const key of "hi") app.type(key);
    app.type("\r");
    await settle();
    assert.match(text(), /│ hi\s+Sent\. It reads this/);
    messages.push({ role: "user", content: "hi" });
    assert.doesNotMatch(text(), /Sent\./);

    app.type("\x18");
    assert.match(text(), /Press again to stop/);
    app.type("x"); // Anything else calls it off.
    app.type("\x7f");
    assert.doesNotMatch(text(), /Press again/);
    assert.deepEqual(asked(), [
      ["subagents:rpc:steer", { agentId: "a", message: "hi" }],
    ]);
    app.type("\x18");
    app.type("\x18");
    await settle();
    assert.deepEqual(asked()[1], ["subagents:rpc:stop", { agentId: "a" }]);
    app.type("\x1b");
    await settle();
    assert.equal(app.dialog(), undefined);
  } finally {
    delete globals[MANAGER];
    app.close();
  }
});

test("a stopped subagent: no Stop, no call left running, and Esc always leaves", async () => {
  const run = {
    id: "b",
    type: "worker",
    description: "Slow one",
    status: "stopped",
    settling: true,
    startedAt: Date.now(),
    toolUses: 1,
  };
  const messages: object[] = [
    {
      role: "assistant",
      content: [
        {
          type: "toolCall",
          id: "one",
          name: "bash",
          arguments: { command: "sleep" },
        },
      ],
    },
  ];
  const globals = globalThis as Record<symbol, unknown>;
  globals[MANAGER] = { getRecord: () => ({ session: { messages } }) };
  const app = openApp({
    served: {
      "subagents:rpc:list": { agents: [run] },
      "subagents:rpc:stop": {},
    },
  });
  try {
    await settle();
    app.click("Slow one");
    await settle();
    assert.match(app.dialog()!, /bash sleep {2}running/);
    assert.doesNotMatch(app.dialog()!, /ctrl\+x stop/);
    app.type("\x18");
    app.type("\x18");
    await settle();
    assert.ok(!app.requests.some(([channel]) => channel.endsWith("stop")));

    // Clicking in the text box moves its cursor.
    for (const key of "hello") app.type(key);
    const lines = app.dialog()!.split("\n");
    const y = lines.findIndex((line) => line.includes("hello"));
    app.clickDialog(lines[y]!.indexOf("hello"), y);
    app.type("X");
    assert.match(app.dialog()!, /Xhello/);

    app.emit("subagents:completed", { ...run, settling: undefined });
    assert.doesNotMatch(app.dialog()!, /bash sleep {2}running/);
    app.type("\x1b"); // Empties the box first.
    app.type("\x1b");
    await settle();
    assert.equal(app.dialog(), undefined);
  } finally {
    delete globals[MANAGER];
    app.close();
  }
});
