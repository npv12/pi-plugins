import { visibleWidth } from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import test from "node:test";

import {
  Button,
  Columns,
  DEFAULT_BUTTON_OPTIONS,
  Field,
  Paragraph,
  Rows,
  SearchBar,
  Switch,
  around,
  fitPath,
  heatMeter,
  highlight,
  leftColor,
  leftMeter,
  stackedMeter,
} from "../src/kit/index.ts";
import { fakeTheme, mouse, plain } from "./helpers.ts";

const theme = fakeTheme();
const getTheme = () => theme;

test("Rows light up and act as one per row, and follow their data", () => {
  const pressed: string[] = [];
  let names = ["a", "b"];
  const rows = new Rows(getTheme, () => [
    { lines: ["title"] },
    ...names.map((name) => ({
      lines: [name, `${name}2`],
      activeLines: [`>${name}`, `>${name}2`],
      onPress: () => pressed.push(name),
    })),
  ]);
  assert.deepEqual(plain(rows, 6), ["title", "a", "a2", "b", "b2"]);
  rows.handleMouse(mouse({ y: 4 }));
  assert.equal(rows.handleMouse(mouse({ y: 0 })), undefined);
  assert.deepEqual(pressed, ["b"]);

  assert.equal(rows.handleMouse(mouse({ type: "move", y: 2 }))?.render, true);
  assert.equal(rows.handleMouse(mouse({ type: "move", y: 1 }))?.render, false);
  assert.deepEqual(plain(rows, 6), ["title", ">a    ", ">a2   ", "b", "b2"]);
  assert.equal(rows.leave(), true);

  assert.deepEqual(
    rows.stops().map(({ top, height }) => [top, height]),
    [
      [1, 2],
      [3, 2],
    ]
  );
  rows.stops()[1]!.focus(true);
  assert.equal(plain(rows, 6)[3], ">b    ");
  names = ["a"];
  assert.deepEqual(plain(rows, 6), ["title", "a", "a2"]);
  assert.equal(rows.stops()[0]!.focused, false);
});

test("Columns share the width, center the lower one, and place the mouse", () => {
  const pressed: string[] = [];
  let dial = true;
  const columns = new Columns([
    {
      child: new Field(getTheme, {
        value: "Opus",
        onPress: () => pressed.push("field"),
      }),
    },
    {
      child: new Button(getTheme, {
        ...DEFAULT_BUTTON_OPTIONS,
        label: "◑",
        onPress: () => pressed.push("dial"),
      }),
      width: 5,
      isVisible: () => dial,
    },
  ]);
  assert.deepEqual(plain(columns, 20), [
    "╭────────────╮      ",
    "│ Opus     ▾ │   ◑  ",
    "╰────────────╯      ",
  ]);
  const click = (x: number, y: number) =>
    columns.handleMouse(mouse({ x, y, width: 20, height: 3 }));
  click(17, 1);
  click(17, 0); // Above the button.
  click(14, 1); // Between them.
  click(3, 0);
  assert.deepEqual(pressed, ["dial", "field"]);
  assert.deepEqual(
    columns.stops().map(({ top }) => top),
    [0, 1]
  );
  dial = false;
  assert.equal(plain(columns, 20)[1], "│ Opus           ▾ │");
  for (const width of [1, 3, 7]) {
    for (const line of columns.render(width)) {
      assert.ok(visibleWidth(line) <= width);
    }
  }
});

test("Switch turns on what is clicked, and the keyboard steps through", () => {
  let active: "scoped" | "all" = "scoped";
  const choice = new Switch(getTheme, {
    options: [
      { id: "scoped", label: "Scoped" },
      { id: "all", label: () => "All 9" },
    ],
    getActive: () => active,
    onSelect: (id) => (active = id),
  });
  assert.deepEqual(plain(choice, 20), ["  Scoped    All 9   "]);
  choice.handleMouse(mouse({ x: 15, width: 20 }));
  assert.equal(active, "all");
  choice.stops()[0]!.press();
  assert.equal(active, "scoped");
});

test("SearchBar takes typing, and Escape empties it before it is passed on", () => {
  let changes = 0;
  let focused = 0;
  const bar = new SearchBar(getTheme, {
    placeholder: "Search",
    getAside: () => "3 found",
    onChange: () => changes++,
    onFocus: () => focused++,
  });
  assert.equal(plain(bar, 24)[1], "│ Search       3 found │");
  assert.equal(bar.takes("\x1b[D"), false); // Left is for the owner while empty.
  assert.equal(bar.takes("\x1b"), false);
  for (const key of "Fix it") assert.equal(bar.takes(key), true);
  assert.deepEqual(bar.words, ["fix", "it"]);
  assert.equal(bar.takes("\x1b[D"), true);
  assert.equal(bar.takes("\x1b[A"), false); // Up never is for the text.
  assert.equal(bar.takes("\r"), false);
  assert.equal(bar.takes("\x1b"), true);
  assert.equal(bar.text, "");
  assert.equal(changes, 7);
  bar.handleMouse(mouse({}));
  assert.equal(focused, 1);
});

test("text is wrapped, shortened and marked", () => {
  const text = new Paragraph(() => ["one two three", "", "four"]);
  assert.deepEqual(plain(text, 8), ["one two", "three", "", "four"]);
  assert.equal(fitPath("src/kit/rows.ts", 40), "src/kit/rows.ts");
  assert.equal(fitPath("pi-sano/src/kit/rows.ts", 18), ".../kit/rows.ts");
  const mark = (words: string[]) =>
    highlight(
      "Fix the fix",
      words,
      (part) => `[${part}]`,
      (part) => part
    );
  assert.equal(mark(["fix"]), "[Fix] the [fix]");
  assert.equal(mark([]), "Fix the fix");
  const line = `${"x".repeat(50)} timeout here`;
  assert.ok(around(line, ["timeout"], 20).includes("timeout"));
  assert.ok(visibleWidth(around(line, ["timeout"], 20)) <= 20);
});

test("meters fill their width exactly, and never hide a small amount", () => {
  for (const ratio of [0, 0.001, 0.5, 1, 1.4]) {
    assert.equal(visibleWidth(heatMeter(theme, ratio, 30)), 30);
    assert.equal(visibleWidth(leftMeter(theme, ratio * 100, 30)), 30);
  }
  assert.notEqual(heatMeter(theme, 0.001, 30), heatMeter(theme, 0, 30));
  assert.deepEqual([50, 49, 20, 19].map(leftColor), [
    "success",
    "warning",
    "warning",
    "error",
  ]);
  const parts = [1, 0, 5000, 3].map((size) => ({
    size,
    color: "accent" as const,
  }));
  assert.equal(visibleWidth(stackedMeter(theme, parts, 30)), 30);
  assert.equal(visibleWidth(stackedMeter(theme, [], 30)), 30);
});
