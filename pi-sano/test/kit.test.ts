import {
  type Component,
  HStack,
  ScrollView,
  type Terminal,
  TuiAltScreen,
  type TuiMouseEvent,
  stripTerminalSequences,
  visibleWidth,
} from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import test from "node:test";

import {
  Body,
  Button,
  Card,
  DEFAULT_BUTTON_OPTIONS,
  DEFAULT_CARD_OPTIONS,
  Dialog,
  Grip,
  Header,
  Stack,
  TabGroup,
  center,
  paintBg,
  spread,
} from "../src/kit/index.ts";
import { fakeTheme, mouse } from "./helpers.ts";

test("layout helpers keep exact terminal columns across ANSI codes, wide chars, and narrow widths", () => {
  const theme = fakeTheme();
  assert.equal(center("hello", 0), "");
  assert.equal(center("hello", -4), "");
  assert.equal(spread("left", "right", 0), "");

  // center() must measure visibleWidth, not string.length (which counts ANSI bytes).
  const centeredAnsi = center(theme.fg("accent", "OK"), 6);
  assert.equal(visibleWidth(centeredAnsi), 6);
  assert.equal(stripTerminalSequences(centeredAnsi), "  OK  ");

  const centeredWide = center("日本", 8);
  assert.equal(visibleWidth(centeredWide), 8);
  assert.equal(centeredWide, "  日本  ");

  // spread() keeps right intact and truncates left first.
  const line = spread("Very long heading", "42%", 14);
  assert.equal(visibleWidth(line), 14);
  assert.ok(line.endsWith("42%"));
});

test("paintBg restores parent background after both full resets and nested background resets", () => {
  const theme = fakeTheme();
  const cardBg = theme.getBgAnsi("customMessageBg");
  const inner = `${theme.getBgAnsi("selectedBg")}Btn\x1b[49m`;
  const painted = paintBg(theme, "customMessageBg", ` ${inner} `);
  assert.ok(painted.startsWith(cardBg));
  assert.ok(painted.includes(`Btn${cardBg} `));
  assert.ok(painted.endsWith("\x1b[49m"));
});

test("Button handles keyboard press, click, hover, and disabled state", () => {
  const theme = fakeTheme();
  let clicks = 0;
  const button = new Button(() => theme, {
    ...DEFAULT_BUTTON_OPTIONS,
    label: "Save",
    onPress: () => clicks++,
  });

  const idle = button.render(12);
  assert.equal(idle.length, 1);
  assert.equal(visibleWidth(idle[0]!), 12);
  assert.equal(stripTerminalSequences(idle[0]!), "    Save    ");

  // Keyboard Enter and Space both press the button.
  button.handleInput("\r");
  button.handleInput(" ");
  assert.equal(clicks, 2);

  // Mouse hover changes styling; leave() clears it.
  const move = button.handleMouse(
    mouse({ type: "move", button: "none", x: 3 })
  );
  assert.equal(move?.render, true);
  const hovered = button.render(12);
  assert.notEqual(hovered[0], idle[0]);
  button.leave();
  assert.equal(button.render(12)[0], idle[0]);

  // Left click presses; right click is ignored.
  button.handleMouse(mouse({ type: "click", button: "left", x: 3 }));
  button.handleMouse(mouse({ type: "click", button: "right", x: 3 }));
  assert.equal(clicks, 3);

  // Disabled ignores both keyboard and mouse.
  button.setDisabled(true);
  button.handleInput("\r");
  assert.equal(
    button.handleMouse(mouse({ type: "click", button: "left", x: 3 })),
    undefined
  );
  assert.equal(clicks, 3);
});

test("Header draws title with optional right-aligned › action", () => {
  const theme = fakeTheme();
  const plain = new Header(() => theme, { title: "Session" });
  assert.equal(visibleWidth(plain.render(20)[0]!), 20);
  assert.ok(!stripTerminalSequences(plain.render(20)[0]!).includes("›"));

  let opened = 0;
  const action = new Header(() => theme, {
    title: "Quota",
    onOpen: () => opened++,
  });
  const line = action.render(20)[0]!;
  assert.equal(visibleWidth(line), 20);
  assert.ok(stripTerminalSequences(line).endsWith("›"));
  action.handleMouse(mouse({ x: 19, y: 0 }));
  assert.equal(opened, 1);

  let aside = "Anthropic";
  const model = new Header(() => theme, {
    title: "Model",
    getAside: () => aside,
  });
  const drawn = (width: number) =>
    stripTerminalSequences(model.render(width)[0]!);
  assert.equal(drawn(20), "Model      Anthropic");
  aside = "after this run";
  assert.equal(drawn(16), "Model  after ...");
  assert.equal(drawn(5), "Model");
});

test("Card renders exact widths in bordered & surface modes and translates child mouse coordinates", () => {
  const theme = fakeTheme();
  let pressed = 0;
  const header = new Header(() => theme, { title: "Confirm" });
  const ok = new Button(() => theme, {
    ...DEFAULT_BUTTON_OPTIONS,
    label: "OK",
    onPress: () => pressed++,
  });
  const note: Component = { render: () => ["Details"], invalidate() {} };

  const card = new Card(() => theme, {
    bordered: true,
    children: [header, note, ok],
  });

  const lines = card.render(30);
  // Layout (PADDING_Y = 1, GAP = 1):
  // y=0: top border ╭───╮
  // y=1: top padding
  // y=2: header ("Confirm")
  // y=3: gap
  // y=4: note ("Details")
  // y=5: gap
  // y=6: button ("OK")
  // y=7: bottom padding
  // y=8: bottom border ╰───╯
  assert.equal(lines.length, 9);
  for (const line of lines) assert.equal(visibleWidth(line), 30);
  assert.ok(stripTerminalSequences(lines[0]!).startsWith("╭"));
  assert.ok(stripTerminalSequences(lines[8]!).startsWith("╰"));

  // Clicking border/padding outside inner content does nothing.
  assert.equal(card.handleMouse(mouse({ x: 0, y: 6 })), undefined);
  assert.equal(card.handleMouse(mouse({ x: 2, y: 6 })), undefined);
  assert.equal(pressed, 0);

  // Clicking inside button row (insetX = 1 border + 2 padding = 3) triggers button.
  card.handleMouse(mouse({ x: 5, y: 6 }));
  assert.equal(pressed, 1);

  // Surface mode (bordered: false) also holds exact width invariant.
  const surface = new Card(() => theme, {
    ...DEFAULT_CARD_OPTIONS,
    children: [header, note],
  });
  for (const line of surface.render(24)) assert.equal(visibleWidth(line), 24);
});

test("Grip follows the mouse only while the left button drags it", () => {
  const theme = fakeTheme();
  const columns: number[] = [];
  const grip = new Grip(() => theme, {
    getHeight: () => 5,
    onDrag: (column) => columns.push(column),
  });
  assert.deepEqual(grip.render().map(stripTerminalSequences), [
    "│",
    "│",
    "│",
    "│",
    "│",
  ]);

  const drag = mouse({ type: "drag", screenX: 100 });
  assert.equal(grip.handleMouse(drag), undefined);
  grip.handleMouse(mouse({ type: "press", button: "right" }));
  grip.handleMouse(drag);
  assert.deepEqual(columns, []);

  // Capturing keeps the drag alive when the mouse leaves the line.
  assert.deepEqual(grip.handleMouse(mouse({ type: "press" })), {
    capture: true,
  });
  grip.handleMouse(drag);
  grip.handleMouse(mouse({ type: "release" }));
  grip.handleMouse(mouse({ type: "drag", screenX: 90 }));
  assert.deepEqual(columns, [100]);
});

/** Two tabs in 12 rows: the first with a button and more text than fits, the second nearly empty. */
function openTabs() {
  const theme = fakeTheme();
  let active: "one" | "two" = "one";
  let pressed = 0;
  const button = new Button(() => theme, {
    ...DEFAULT_BUTTON_OPTIONS,
    label: "Go",
    onPress: () => pressed++,
  });
  const text = (...lines: string[]): Component => ({
    render: () => lines,
    invalidate() {},
  });
  const rows = Array.from({ length: 20 }, (_, row) => `row ${row}`);
  const group = new TabGroup(() => theme, {
    tabs: [
      { id: "one", title: "One", children: [button, text(...rows)] },
      { id: "two", title: "Second", children: [text("short")] },
    ],
    getActive: () => active,
    onSelect: (id) => (active = id),
    getHeight: () => 12,
  });
  const [strip, one, two] = group.children as [
    Component,
    ScrollView,
    ScrollView,
  ];
  return {
    theme,
    group,
    strip,
    button,
    one,
    two,
    onePane: one.children[0]!,
    active: () => active,
    pressed: () => pressed,
    /** What Pi's layout shows, before cutting it to the screen. */
    draw: () => [
      ...strip.render(30),
      ...(active === "one" ? one : two).render(30),
    ],
  };
}

test("TabGroup draws the children of the active tab on a full background", () => {
  const { theme, group, draw, strip } = openTabs();
  const plain = () => draw().map(stripTerminalSequences);
  assert.match(plain()[1]!, /One +Second/);
  assert.match(plain()[4]!, /^ {2} +Go +$/);
  assert.equal(plain()[5]!.trim(), "");
  assert.equal(plain()[6]!.trimEnd(), "  row 0");

  group.handleInput("\x1b[C"); // Right.
  assert.equal(plain()[4]!.trimEnd(), "  short");
  assert.equal(plain().length, 12);
  for (const line of draw()) {
    assert.equal(visibleWidth(line), 30);
    assert.ok(line.startsWith(theme.getBgAnsi("customMessageBg")));
  }
  for (const width of [1, 5, 12]) {
    for (const line of strip.render(width)) {
      assert.equal(visibleWidth(line), width);
    }
  }
});

test("TabGroup changes tab by click and by key, and each tab keeps its scroll position", () => {
  const { group, strip, active, one, two } = openTabs();
  const click = (x: number) =>
    strip.handleMouse!(mouse({ x, y: 1, width: 30 }));
  click(24);
  assert.equal(active(), "two");
  click(5);
  assert.equal(active(), "one");
  click(0); // The margin is not a tab.
  click(29);
  assert.equal(active(), "one");

  one.updateLayout(22, 8, () => {});
  two.updateLayout(8, 8, () => {});
  group.handleInput("\x1b[6~"); // Page down.
  assert.equal(one.scrollTop, 8);
  group.handleInput("\t");
  assert.equal(active(), "two");
  group.handleInput("\x1b[6~");
  assert.equal(two.scrollTop, 0);
  group.handleInput("\t"); // Past the last tab comes the first.
  assert.equal(active(), "one");
  assert.equal(one.scrollTop, 8);
  group.handleInput("\x1b[D"); // Left, before the first comes the last.
  assert.equal(active(), "two");
});

test("TabGroup passes the mouse to its children and clears their hover", () => {
  const { group, strip, button, onePane, draw, pressed } = openTabs();
  const idle = button.render(26)[0];
  const at = (overrides: Partial<TuiMouseEvent>) =>
    mouse({ width: 30, height: 22, ...overrides });
  const over = at({ type: "move", button: "none", x: 5, y: 0 });
  const hover = () => {
    onePane.handleMouse!(over);
    assert.notEqual(button.render(26)[0], idle);
  };
  draw();

  onePane.handleMouse!(at({ x: 5, y: 0 }));
  assert.equal(pressed(), 1);

  hover();
  const away = onePane.handleMouse!(at({ type: "move", x: 5, y: 3 }));
  assert.equal(away?.render, true);
  assert.equal(button.render(26)[0], idle);
  hover();
  const onStrip = at({ type: "move", x: 5, y: 1 });
  assert.equal(strip.handleMouse!(onStrip)?.render, true);
  assert.equal(button.render(26)[0], idle);
  assert.equal(strip.handleMouse!(onStrip)?.render, false);
  hover();
  group.leave();
  assert.equal(button.render(26)[0], idle);
});

/** A tab group beside a long chat, on Pi's real fullscreen renderer. */
function openScreen() {
  const theme = fakeTheme();
  let send!: (data: string) => void;
  const terminal = new Proxy(
    { columns: 100, rows: 14, start: (input: typeof send) => (send = input) },
    { get: (known, key) => Reflect.get(known, key) ?? (() => {}) }
  );
  const tui = new TuiAltScreen(terminal as unknown as Terminal, false);
  const lines = Array.from({ length: 80 }, (_, row) => `chat ${row}`);
  const chat = new ScrollView(
    { render: () => lines, invalidate() {} },
    { primary: true }
  );
  let active = "long";
  const group = new TabGroup(() => theme, {
    tabs: [
      {
        id: "long",
        title: "Long",
        children: Array.from(
          { length: 20 },
          (_, row) =>
            new Header(() => theme, { title: `H${row}`, onOpen: () => {} })
        ),
      },
      { id: "short", title: "Short", children: [] },
    ],
    getActive: () => active,
    onSelect: (id) => (active = id),
    getHeight: () => 14,
  });
  tui.setLayoutRoot(
    new HStack([
      { component: chat, basis: 0, grow: 1 },
      { component: group, basis: 40, shrink: 0 },
    ])
  );
  tui.start();
  const draw = () => (tui as unknown as { doRender(): void }).doRender();
  draw();
  const report = (code: number, x: number, y: number, end = "M") => {
    send(`\x1b[<${code};${x + 1};${y + 1}${end}`);
    draw();
  };
  const headers = group.children[1]! as ScrollView;
  return {
    chat,
    page: headers,
    stop: () => tui.stop(),
    select: (id: string) => ((active = id), draw()),
    move: (x: number, y: number) => report(35, x, y),
    wheelDown: (x: number, y: number) => report(65, x, y),
    hovered: () =>
      headers
        .render(40)
        .filter((line) => line.includes(theme.fg("accent", " ›")))
        .map((line) => stripTerminalSequences(line).trim().split(" ")[0]),
  };
}

test("on Pi's screen the wheel stays in the tab group and clears the hover", () => {
  const screen = openScreen();
  try {
    screen.move(80, 4);
    assert.deepEqual(screen.hovered(), ["H0"]);
    screen.wheelDown(80, 4);
    assert.ok(screen.page.scrollTop > 0);
    assert.deepEqual(screen.hovered(), []);
    for (let turn = 0; turn < 60; turn++) screen.wheelDown(80, 6);
    screen.wheelDown(80, 1); // Over the titles.
    screen.select("short");
    screen.wheelDown(80, 8);
    assert.equal(screen.chat.scrollTop, 0);
    screen.wheelDown(10, 8);
    assert.ok(screen.chat.scrollTop > 0);
  } finally {
    screen.stop();
  }
});

test("TabGroup falls back to its first tab, and can have none", () => {
  const theme = fakeTheme();
  const make = (titles: string[]) =>
    new TabGroup(() => theme, {
      tabs: titles.map((title) => ({ id: title, title, children: [] })),
      getActive: () => "gone",
      onSelect: () => {},
      getHeight: () => 6,
    });
  const strip = make(["One", "Two"]).children[0]!;
  const underline = stripTerminalSequences(strip.render(16)[2]!);
  assert.equal(underline, "  ━━━━━━        ");
  const none = make([]);
  none.handleInput("\t");
  assert.equal(none.children[0]!.render(16).length, 4);
});

test("Body indents its children and passes them the mouse", () => {
  const theme = fakeTheme();
  let pressed = 0;
  const button = new Button(() => theme, {
    ...DEFAULT_BUTTON_OPTIONS,
    label: "Go",
    onPress: () => pressed++,
  });
  const note: Component = { render: () => ["note"], invalidate() {} };
  const body = new Body([note, button]);
  assert.deepEqual(body.render(12).map(stripTerminalSequences), [
    "  note",
    "      Go    ",
  ]);
  for (const width of [1, 2, 3]) {
    for (const line of body.render(width)) {
      assert.ok(visibleWidth(line) <= width);
    }
  }

  body.render(12);
  const click = (x: number, y: number) =>
    body.handleMouse(mouse({ x, y, width: 12, height: 2 }));
  assert.equal(click(1, 1), undefined); // The indent is not the button.
  assert.equal(click(2, 1)?.target.component, button);
  assert.equal(pressed, 1);
});

/** A dialog of 16 rows at most, with a pinned button and `count` rows that can be opened. */
function openDialog(count: number) {
  const theme = fakeTheme();
  const opened: string[] = [];
  let closed = 0;
  const go = new Button(() => theme, {
    ...DEFAULT_BUTTON_OPTIONS,
    label: "Go",
    onPress: () => opened.push("Go"),
  });
  const rows = Array.from(
    { length: count },
    (_, row) =>
      new Header(() => theme, {
        title: `H${row}`,
        onOpen: () => opened.push(`H${row}`),
      })
  );
  const dialog = new Dialog(() => theme, {
    title: "Model",
    hints: "esc close",
    pinned: [go],
    children: rows,
    getHeight: () => 20,
    onClose: () => closed++,
  });
  const draw = () => dialog.render(30).map(stripTerminalSequences);
  return {
    theme,
    dialog,
    go,
    opened,
    draw,
    closed: () => closed,
    at: (y: number, overrides: Partial<TuiMouseEvent> = {}) =>
      dialog.handleMouse(
        mouse({ x: 5, y, width: 30, height: draw().length, ...overrides })
      ),
    hovered: () =>
      dialog
        .render(30)
        .filter((line) => line.includes(theme.fg("accent", " ›")))
        .map((line) => stripTerminalSequences(line).split(" ")[1]),
  };
}

test("Dialog draws its title, pinned part, children and hints in a box", () => {
  const { draw, dialog } = openDialog(2);
  assert.deepEqual(draw(), [
    `╭${"─".repeat(28)}╮`,
    "│ Model                      │",
    "│                            │",
    "│             Go             │",
    "│                            │",
    "│ H0                       › │",
    "│ H1                       › │",
    "│                            │",
    "│ esc close                  │",
    `╰${"─".repeat(28)}╯`,
  ]);
  for (const width of [1, 3, 4, 5, 12]) {
    for (const line of dialog.render(width)) {
      assert.equal(visibleWidth(line), width);
    }
  }
});

test("Dialog scrolls what does not fit, and closes on Escape", () => {
  const { draw, dialog, at, closed } = openDialog(20);
  const shown = () => draw()[1]!.replace(/[│ ]+/g, " ").trim();
  assert.equal(draw().length, 16);
  assert.equal(shown(), "Model 1-8 of 20");
  dialog.handleInput("\x1b[B"); // Down.
  assert.equal(shown(), "Model 1-8 of 20"); // The next row was on screen.
  dialog.handleInput("\x1b[6~"); // Page down, twice.
  dialog.handleInput("\x1b[6~");
  assert.equal(shown(), "Model 13-20 of 20");
  at(6, { type: "wheel", wheelDelta: -3 });
  assert.equal(shown(), "Model 10-17 of 20");
  dialog.handleInput("\x1b[5~");
  dialog.handleInput("\x1b[5~");
  dialog.handleInput("\x1b[A");
  assert.equal(shown(), "Model 1-8 of 20");
  assert.equal(closed(), 0);
  dialog.handleInput("\x1b");
  assert.equal(closed(), 1);
});

test("Dialog passes the mouse to what is drawn under it", () => {
  const { at, opened, hovered, dialog } = openDialog(20);
  at(3);
  at(5);
  at(6, { type: "wheel", wheelDelta: 4 });
  at(12);
  assert.deepEqual(opened, ["Go", "H0", "H11"]);
  at(0); // Border, title, blank lines, hints and the sides do nothing.
  for (const y of [1, 2, 4, 13, 14, 15]) at(y);
  at(5, { x: 1 });
  at(5, { x: 28 });
  assert.equal(opened.length, 3);

  at(5, { type: "move" });
  assert.deepEqual(hovered(), ["H4"]);
  assert.equal(at(4, { type: "move" })?.render, true);
  assert.deepEqual(hovered(), []);
  at(5, { type: "move" });
  at(5, { type: "wheel", wheelDelta: 1 });
  assert.deepEqual(hovered(), []);
  at(5, { type: "move" });
  assert.equal(dialog.leave(), true);
  assert.deepEqual(hovered(), []);
});

test("Stack leaves no gap for a child that draws nothing, and places the rest", () => {
  const theme = fakeTheme();
  let shown = false;
  let pressed = 0;
  const maybe: Component = {
    render: () => (shown ? ["maybe"] : []),
    invalidate() {},
  };
  const last = new Header(() => theme, {
    title: "Last",
    onPress: () => pressed++,
  });
  const stack = new Stack(
    [{ render: () => ["first"], invalidate() {} }, maybe, last],
    { gap: 1, isVisible: () => pressed < 2 }
  );
  const drawn = () => stack.render(8).map(stripTerminalSequences);
  assert.deepEqual(drawn(), ["first", "", "Last    "]);
  assert.equal(stack.stops()[0]!.top, 2);
  shown = true;
  assert.deepEqual(drawn(), ["first", "", "maybe", "", "Last    "]);
  assert.equal(stack.stops()[0]!.top, 4);
  assert.equal(stack.handleMouse(mouse({ y: 3, width: 8 })), undefined);
  stack.handleMouse(mouse({ y: 4, width: 8 }));
  stack.stops()[0]!.press();
  assert.equal(pressed, 2);
  assert.deepEqual(drawn(), []);
  assert.deepEqual(stack.stops(), []);
});

test("Header tells its title from its arrow, and shimmers while busy", async () => {
  const theme = fakeTheme();
  const done: string[] = [];
  let busy = false;
  let frames = 0;
  const header = new Header(() => theme, {
    title: "Quota",
    onPress: () => done.push("refresh"),
    onOpen: () => done.push("details"),
    busy: { isBusy: () => busy, redraw: () => frames++ },
  });
  header.handleMouse(mouse({ x: 2, width: 30 }));
  header.handleMouse(mouse({ x: 29, width: 30 }));
  header.stops()[0]!.press();
  assert.deepEqual(done, ["refresh", "details", "refresh"]);

  const idle = header.render(30)[0]!;
  busy = true;
  const lit = header.render(30)[0]!;
  assert.notEqual(lit, idle);
  assert.equal(stripTerminalSequences(lit), stripTerminalSequences(idle));
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(frames, 1);
});
