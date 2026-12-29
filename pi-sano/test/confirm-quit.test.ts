import assert from "node:assert/strict";
import test from "node:test";

import { openApp } from "./fake-app.ts";

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("Ctrl+C opens a confirmation popup before quitting, and respects cancel and confirm", async () => {
  let shutDown = 0;
  const app = openApp({
    session: {
      shutdown: () => shutDown++,
    },
  });
  try {
    await settle();

    // Press Ctrl+C in the main composer
    app.type("\x03");
    await settle();
    assert.match(app.dialog()!, /Quit Pi\?/);
    assert.match(app.dialog()!, /Are you sure you want to quit\?/);
    assert.match(app.dialog()!, /Cancel/);
    assert.match(app.dialog()!, /Quit/);

    // Repeat Ctrl+C inside popup does NOT accidentally quit
    app.type("\x03");
    await settle();
    assert.equal(shutDown, 0);
    assert.ok(app.dialog());

    // Pressing Escape cancels without quitting
    app.type("\x1b");
    await settle();
    assert.equal(app.dialog(), undefined);
    assert.equal(shutDown, 0);

    // Works while agent is working (warns the user), and pressing 'n' cancels
    app.fire("agent_start");
    app.type("\x03");
    await settle();
    assert.match(app.dialog()!, /The agent is still working\./);
    app.type("n");
    await settle();
    assert.equal(app.dialog(), undefined);
    assert.equal(shutDown, 0);

    // Choosing Quit via right arrow + enter shuts down
    app.type("\x03");
    await settle();
    assert.match(app.dialog()!, /Quit Pi\?/);
    app.type("\x1b[C"); // right arrow moves from Cancel to Quit
    app.type("\r");
    await settle();
    assert.equal(app.dialog(), undefined);
    assert.equal(shutDown, 1);

    // Also works when sidebar has focus, and 'y' confirms immediately
    app.press("ctrl+shift+i");
    app.type("\x03");
    await settle();
    assert.match(app.dialog()!, /Quit Pi\?/);
    app.type("y");
    await settle();
    assert.equal(app.dialog(), undefined);
    assert.equal(shutDown, 2);
  } finally {
    app.close();
  }
});
