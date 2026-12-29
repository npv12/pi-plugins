import type { Component, Container, TUI } from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import test from "node:test";

import { wrapLayout } from "../src/host/pi-internals.ts";
import { MouseEventType } from "../src/kit/index.ts";
import { fakeViewportTui, openApp } from "./fake-app.ts";
import { mouse } from "./helpers.ts";

test("wrapLayout swaps fullscreen layoutRoot and restores cleanly", () => {
  const chat: Component = { render: () => ["chat"], invalidate() {} };
  const { tui, getLayoutRoot } = fakeViewportTui(chat);

  // Non-viewport TUI returns undefined.
  assert.equal(
    wrapLayout(
      { terminal: { columns: 80, rows: 24 } } as unknown as TUI,
      (c) => c
    ),
    undefined
  );

  let wrapped!: Component;
  const layout = wrapLayout(tui, (inner) => {
    assert.equal(inner, chat);
    wrapped = { render: () => ["wrapped"], invalidate() {} };
    return wrapped;
  })!;
  assert.equal(getLayoutRoot(), wrapped);
  assert.equal(layout.mounted(), true);
  layout.undo();
  assert.equal(getLayoutRoot(), chat);

  // Pi puts its own layout back when it leaves fullscreen; undoing must not bring the old one along.
  const again = wrapLayout(tui, () => wrapped)!;
  const fresh: Component = { render: () => ["fresh"], invalidate() {} };
  tui.setLayoutRoot(fresh);
  assert.equal(again.mounted(), false);
  again.undo();
  assert.equal(getLayoutRoot(), fresh);
});

test("the footer icon hides and shows the sidebar, and closing removes it", () => {
  const app = openApp();
  assert.notEqual(app.getLayoutRoot(), app.chat);
  assert.equal(app.sidebarShown(), true);
  app.clickIcon();
  assert.equal(app.sidebarShown(), false);
  app.clickIcon();
  assert.equal(app.sidebarShown(), true);
  assert.equal(app.close().sidebar, true);
  assert.equal(app.getLayoutRoot(), app.chat);
});

test("a narrow terminal has no sidebar", () => {
  const app = openApp({ columns: 80 });
  assert.equal(app.sidebarShown(), false);
  app.clickIcon();
  assert.equal(app.sidebarShown(), false);
  app.close();
});

test("one click brings the sidebar back after leaving fullscreen and returning", () => {
  const app = openApp();
  app.tui.setLayoutRoot(undefined);
  assert.equal(app.sidebarShown(), false);
  app.tui.setLayoutRoot(app.chat);
  assert.equal(app.sidebarShown(), false);
  app.clickIcon();
  assert.equal(app.sidebarShown(), true);
  app.close();
  assert.equal(app.getLayoutRoot(), app.chat);
});

test("dragging the edge stays within limits and is saved", () => {
  const app = openApp();
  const panel = (app.getLayoutRoot() as Container).children.at(-1) as Container;
  const grip = panel.children[0]!;
  const drag = (screenX: number) => {
    grip.handleMouse!(mouse({ type: MouseEventType.Press }));
    grip.handleMouse!(mouse({ type: MouseEventType.Drag, screenX }));
    grip.handleMouse!(mouse({ type: MouseEventType.Release }));
  };
  drag(95);
  drag(10); // 130 columns is more than allowed.
  assert.equal(app.close().sidebarWidth, 56);
});

test("clicking a tab shows it and saves it", () => {
  const app = openApp();
  const panel = (app.getLayoutRoot() as Container).children.at(-1) as Container;
  const [strip, ...pages] = (panel.children[1] as Container).children;
  assert.equal(pages.length, 3);
  strip!.handleMouse!(mouse({ x: 17, y: 1, width: 39 }));
  assert.equal(app.close().tab, "activity");
});

test("the keyboard goes to the sidebar, and always comes back to the text box", () => {
  const app = openApp();
  const enter = () => {
    app.press("ctrl+shift+i");
    assert.equal(app.getFocused(), app.tabs());
  };
  enter();
  app.type("\x1b");
  assert.equal(app.getFocused(), app.editor);
  enter();
  app.press("ctrl+shift+i");
  assert.equal(app.getFocused(), app.editor);
  enter();
  app.clickIcon();
  assert.equal(app.sidebarShown(), false);
  assert.equal(app.getFocused(), app.editor);

  // Entering a hidden sidebar shows it, also after Pi has left fullscreen and returned.
  enter();
  assert.equal(app.sidebarShown(), true);
  app.type("\x1b");
  app.tui.setLayoutRoot(app.chat);
  enter();
  assert.equal(app.sidebarShown(), true);
  app.press("ctrl+shift+a");
  assert.equal(app.close().tab, "activity");
});

const model = (id: string, more = {}) => ({
  id,
  name: `Claude ${id}`,
  provider: "Anthropic",
  reasoning: true,
  contextWindow: 200_000,
  ...more,
});

test("the model is chosen from the scoped ones or all, and waits for a run to end", async () => {
  const [opus, haiku, sonnet] = ["Opus", "Haiku", "Sonnet"].map((id) =>
    model(id)
  );
  const app = openApp({
    session: {
      model: { ...opus, name: "Default (Claude Opus)" },
      scopedModels: [{ model: opus }, { model: haiku }],
      modelRegistry: {
        getProviderDisplayName: (provider: string) => provider,
        getAvailable: () => [opus, haiku, sonnet],
      },
    },
  });
  const shown = () => app.shown().join("\n");
  assert.match(shown(), /\nModel\n.+\n│ Claude Opus +▾ │\n/);

  app.click("Claude Opus");
  assert.match(app.dialog()!, /Scoped 2 +All 3/);
  assert.match(app.dialog()!, /● Claude Opus/);
  assert.doesNotMatch(app.dialog()!, /Sonnet/);
  app.type("\t");
  for (const key of "sonn") app.type(key);
  assert.doesNotMatch(app.dialog()!, /Haiku/);
  app.type("\r");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.dialog(), undefined);
  assert.deepEqual(app.did, [["model", "Sonnet"]]);

  app.fire("agent_start");
  app.click("Claude Opus");
  for (const key of "haik") app.type(key);
  assert.match(app.dialog()!, /Claude Haiku/);
  app.type("\r");
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(shown(), /Model +after this run\n/);
  assert.equal(app.did.length, 1);
  app.fire("agent_settled");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.did.length, 2);
  assert.deepEqual(app.did[1], ["model", "Haiku"]);
  app.close();
});
