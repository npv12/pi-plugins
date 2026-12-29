import { initTheme } from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import test from "node:test";

import type { Btw } from "../../pi-btw/src/api.ts";
import { openApp } from "./fake-app.ts";

initTheme();
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("side chat is hidden without pi-btw and opens via sidebar, btw:open, or alt+/", async () => {
  const withoutBtw = openApp();
  try {
    await settle();
    assert.ok(!withoutBtw.shown().some((line) => line.includes("Side chat")));
    withoutBtw.press("alt+/");
    await settle();
    assert.equal(withoutBtw.dialog(), undefined);
  } finally {
    withoutBtw.close();
  }

  let current: Btw = {
    mode: "context",
    status: "idle",
    model: "fireworks/kimi-k3",
    messages: [],
    tokens: 0,
  };
  const app = openApp({
    served: {
      "btw:rpc:get": current,
      "btw:rpc:ask": current,
      "btw:rpc:stop": current,
      "btw:rpc:clear": current,
      "btw:rpc:mode": current,
      "btw:rpc:inject": current,
    },
  });
  try {
    await settle();
    assert.ok(app.shown().some((line) => line.includes("Side chat")));

    // Open via btw:open event (emitted by /btw command)
    app.emit("btw:open", {});
    await settle();
    assert.match(app.dialog()!, /‹ Back\s+BTW\s+context/);
    assert.match(app.dialog()!, /Ask a side question/);

    // Ask a question and stream an answer with a read-only tool call
    for (const ch of "Where is auth?") app.type(ch);
    app.type("\r");
    await settle();
    assert.ok(
      app.requests.some(
        ([channel, req]) =>
          channel === "btw:rpc:ask" &&
          (req as { text?: string }).text === "Where is auth?"
      )
    );

    current = {
      mode: "context",
      status: "idle",
      model: "fireworks/kimi-k3",
      tokens: 120,
      messages: [
        { role: "user", text: "Where is auth?", at: 1 },
        {
          role: "assistant",
          text: "It is in `src/auth.ts`.",
          tools: [
            {
              id: "call-1",
              name: "grep",
              arguments: { pattern: "auth" },
              status: "done",
              output: "src/auth.ts:10",
            },
          ],
          at: 2,
        },
      ],
    };
    app.emit("btw:changed", current);
    await settle();

    assert.match(app.dialog()!, /│ Where is auth\?/);
    assert.match(app.dialog()!, /▸ grep auth/);
    assert.match(app.dialog()!, /src\/auth\.ts/);
    assert.match(app.dialog()!, /Send to chat/);

    // Click the tool row to expand its output
    const lines = app.dialog()!.split("\n");
    const toolLine = lines.findIndex((line) => line.includes("▸ grep auth"));
    app.clickDialog(5, toolLine);
    assert.match(app.dialog()!, /▾ grep auth/);
    assert.match(app.dialog()!, /src\/auth\.ts:10/);

    // Ask a follow-up right in the same screen
    for (const ch of "Which header?") app.type(ch);
    app.type("\r");
    await settle();
    assert.ok(
      app.requests.some(
        ([channel, req]) =>
          channel === "btw:rpc:ask" &&
          (req as { text?: string }).text === "Which header?"
      )
    );

    // Toggle mode (ctrl+t), inject (ctrl+s), clear (ctrl+n)
    app.type("\x14");
    await settle();
    assert.ok(
      app.requests.some(
        ([channel, req]) =>
          channel === "btw:rpc:mode" &&
          (req as { mode?: string }).mode === "tangent"
      )
    );

    app.type("\x13");
    await settle();
    assert.ok(
      app.requests.some(
        ([channel, req]) =>
          channel === "btw:rpc:inject" &&
          (req as { kind?: string }).kind === "last"
      )
    );

    app.type("\x0e");
    await settle();
    assert.ok(app.requests.some(([channel]) => channel === "btw:rpc:clear"));

    // Close via alt+/
    app.type("\x1b/");
    await settle();
    assert.equal(app.dialog(), undefined);

    // Reopen via alt+/
    app.press("alt+/");
    await settle();
    assert.match(app.dialog()!, /BTW/);

    // Close via esc
    app.type("\x1b");
    await settle();
    assert.equal(app.dialog(), undefined);
  } finally {
    app.close();
  }
});
