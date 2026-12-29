import type {
  ExtensionUIContext,
  Theme,
} from "@earendil-works/pi-coding-agent";
import {
  type Component,
  type OverlayOptions,
  ScrollView,
  type TUI,
  type Terminal,
  TuiAltScreen,
  type TuiMouseEvent,
  stripTerminalSequences,
} from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import test from "node:test";

import { type DialogHost, openDialog } from "../src/host/open-dialog.ts";
import { captureOutsideMouse } from "../src/host/pi-internals.ts";
import {
  Dialog,
  Header,
  MouseButton,
  MouseEventType,
} from "../src/kit/index.ts";

function mouse(overrides: Partial<TuiMouseEvent>): TuiMouseEvent {
  return {
    type: MouseEventType.Click,
    button: MouseButton.Left,
    x: 0,
    y: 0,
    screenX: 0,
    screenY: 0,
    width: 60,
    height: 10,
    shift: false,
    alt: false,
    ctrl: false,
    ...overrides,
  };
}

test("captureOutsideMouse works through Pi's TUI Proxy and restores cleanly across nested overlays", () => {
  let originalCalls = 0;
  class RealTui {
    dispatchMouseToLayout(_event: TuiMouseEvent) {
      originalCalls++;
      return { handled: false };
    }
  }
  Object.assign(RealTui.prototype, {
    [Symbol.for("@earendil-works/pi-tui/viewport")]: true,
  });
  const real = new RealTui();
  // Mirror Pi's createInteractiveTuiReference Proxy (wraps every method read in a new closure).
  const proxy = new Proxy(
    {},
    {
      get: (_t, prop) => {
        const value = Reflect.get(real, prop, real);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => Reflect.apply(value, real, args);
      },
      set: (_t, prop, value) => Reflect.set(real, prop, value, real),
      has: (_t, prop) => Reflect.has(real, prop),
      getPrototypeOf: () => Reflect.getPrototypeOf(real),
    }
  ) as unknown as TUI;

  const hits: string[] = [];
  const undoOuter = captureOutsideMouse(proxy, () => hits.push("outer"));
  const undoInner = captureOutsideMouse(proxy, () => hits.push("inner"));

  const dispatch = () =>
    (
      proxy as unknown as {
        dispatchMouseToLayout: (e: TuiMouseEvent) => unknown;
      }
    ).dispatchMouseToLayout(mouse({ type: MouseEventType.Press }));

  dispatch();
  assert.deepEqual(hits, ["inner"]);

  undoInner();
  dispatch();
  assert.deepEqual(hits, ["inner", "outer"]);

  undoOuter();
  dispatch();
  assert.equal(originalCalls, 1);
  // Idempotent second undo does not break anything.
  undoOuter();
  assert.equal(
    real.dispatchMouseToLayout,
    RealTui.prototype.dispatchMouseToLayout
  );
});

test("openDialog gives the result, and stops taking the mouse however it ends", async () => {
  class Screen {
    terminal = { rows: 30 };
    chat = 0;
    dispatchMouseToLayout(_event: TuiMouseEvent): unknown {
      this.chat++;
      return undefined;
    }
  }
  Object.assign(Screen.prototype, {
    [Symbol.for("@earendil-works/pi-tui/viewport")]: true,
  });
  const screen = new Screen();
  const press = () =>
    screen.dispatchMouseToLayout(mouse({ type: MouseEventType.Press }));
  let shown!: Component & { dispose(): void };
  const ui = {
    theme: {},
    custom: (make: (...args: unknown[]) => typeof shown) =>
      new Promise((resolve) => (shown = make(screen, {}, {}, resolve))),
  } as unknown as ExtensionUIContext;
  let host!: DialogHost<string>;
  const open = () =>
    openDialog<string>(ui, 40, (given) => {
      host = given;
      return { render: () => [], invalidate() {} };
    });

  const picked = open();
  assert.equal(host.getHeight(), 30);
  host.close("opus");
  assert.equal(await picked, "opus");

  const dismissed = open();
  press();
  assert.equal(await dismissed, undefined);
  assert.equal(screen.chat, 0);

  void open();
  shown.dispose(); // Pi removed it.
  press();
  assert.equal(screen.chat, 1);
});

/** A dialog with 30 rows over a long chat, on Pi's real fullscreen renderer. */
function openOnScreen() {
  const theme = {
    fg: (color: string, text: string) =>
      color === "accent" ? `\x1b[32m${text}\x1b[39m` : text,
    bold: (text: string) => text,
    getBgAnsi: () => "",
  } as unknown as Theme;
  let send!: (data: string) => void;
  const terminal = new Proxy(
    { columns: 80, rows: 20, start: (input: typeof send) => (send = input) },
    { get: (known, key) => Reflect.get(known, key) ?? (() => {}) }
  );
  const tui = new TuiAltScreen(terminal as unknown as Terminal, false);
  const lines = Array.from({ length: 80 }, (_, row) => `chat ${row}`);
  const chat = new ScrollView(
    { render: () => lines, invalidate() {} },
    { primary: true }
  );
  tui.setLayoutRoot(chat);
  tui.start();

  let dialog!: Component;
  const ui = {
    theme,
    custom: (
      make: (...args: unknown[]) => Component,
      { overlayOptions }: { overlayOptions: OverlayOptions }
    ) =>
      new Promise((resolve) => {
        dialog = make(tui, theme, {}, (value: unknown) => {
          overlay.hide();
          resolve(value);
        });
        const overlay = tui.showOverlay(dialog, overlayOptions);
      }),
  } as unknown as ExtensionUIContext;
  const opened: number[] = [];
  const result = openDialog<string>(
    ui,
    40,
    ({ getHeight, close }) =>
      new Dialog(() => theme, {
        title: "Rows",
        hints: "esc close",
        getHeight,
        onClose: close,
        children: Array.from(
          { length: 30 },
          (_, row) =>
            new Header(() => theme, {
              title: `H${row}`,
              onOpen: () => opened.push(row),
            })
        ),
      })
  );
  const draw = () => (tui as unknown as { doRender(): void }).doRender();
  draw();
  const report = (code: number, x: number, y: number, end = "M") => {
    send(`\x1b[<${code};${x + 1};${y + 1}${end}`);
    draw();
  };
  return {
    chat,
    opened,
    result,
    stop: () => tui.stop(),
    move: (x: number, y: number) => report(35, x, y),
    wheelDown: (x: number, y: number) => report(65, x, y),
    click: (x: number, y: number) => {
      report(0, x, y);
      report(0, x, y, "m");
    },
    hovered: () =>
      dialog
        .render(40)
        .filter((line) => line.includes("\x1b[32m ›"))
        .map((line) => stripTerminalSequences(line).split(" ")[1]),
  };
}

test("on Pi's screen a dialog keeps the mouse, and a click outside closes it", async () => {
  const screen = openOnScreen();
  try {
    screen.move(40, 8);
    assert.equal(screen.hovered().length, 1);
    screen.move(2, 8); // Onto the chat.
    assert.deepEqual(screen.hovered(), []);
    screen.wheelDown(2, 8);
    screen.wheelDown(40, 8);
    assert.equal(screen.chat.scrollTop, 0);
    screen.click(2, 8);
    assert.equal(await screen.result, undefined);
    screen.wheelDown(2, 8);
    assert.ok(screen.chat.scrollTop > 0);
  } finally {
    screen.stop();
  }
});

test("on Pi's screen every one of several quick clicks counts", () => {
  const screen = openOnScreen();
  try {
    for (let click = 0; click < 3; click++) screen.click(40, 8);
    assert.equal(screen.opened.length, 3);
  } finally {
    screen.stop();
  }
});
