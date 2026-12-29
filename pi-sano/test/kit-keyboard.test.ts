import type { ScrollView } from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import test from "node:test";

import {
  Dialog,
  Header,
  Paragraph,
  Reader,
  type Row,
  Rows,
  SearchBar,
  TabGroup,
} from "../src/kit/index.ts";
import { fakeTheme, mouse, plain } from "./helpers.ts";

const theme = fakeTheme();
const getTheme = () => theme;
const UP = "\x1b[A";
const DOWN = "\x1b[B";
const PAGE_DOWN = "\x1b[6~";
const ENTER = "\r";
const ESCAPE = "\x1b";
const selected = (lines: readonly string[]) =>
  lines
    .filter((line) => line.includes(theme.getBgAnsi("selectedBg")))
    .map((line) => line.replace(/\x1b\[[\d;]*m/g, "").replace(/[│ ]/g, ""));

function list(names: () => readonly string[], pressed: string[], start = "") {
  return new Rows(getTheme, () =>
    names().map((name): Row => ({
      lines: [name],
      onPress: () => pressed.push(name),
      preferred: name === start,
    }))
  );
}

test("a dialog moves between its rows, keeps the chosen one in view, and searches", () => {
  const all = Array.from({ length: 30 }, (_, index) => `m${index}`);
  const pressed: string[] = [];
  let closed = 0;
  const search = new SearchBar(getTheme, { placeholder: "Search" });
  const rows = list(
    () => all.filter((name) => name.includes(search.text)),
    pressed,
    "m12"
  );
  const dialog = new Dialog(getTheme, {
    title: "Model",
    hints: "esc close",
    search,
    children: [rows],
    getHeight: () => 25,
    onClose: () => closed++,
  });
  const shown = () => selected(dialog.render(30));
  assert.deepEqual(shown(), ["m12"]); // It opens where the chosen one is.
  dialog.handleInput(DOWN);
  assert.deepEqual(shown(), ["m13"]);
  dialog.handleInput(UP);
  dialog.handleInput(ENTER);
  assert.deepEqual(pressed, ["m12"]);

  dialog.handleInput(PAGE_DOWN);
  assert.equal(shown().length, 1);
  dialog.handleInput("2");
  dialog.handleInput("9");
  assert.deepEqual(shown(), ["m29"]);
  dialog.handleInput(ENTER);
  assert.deepEqual(pressed, ["m12", "m29"]);
  dialog.handleInput(ESCAPE);
  assert.equal(search.text, "");
  assert.equal(closed, 0);
  dialog.handleInput(ESCAPE);
  assert.equal(closed, 1);
});

test("a tab shows the cursor only while the group has the keyboard", () => {
  const pressed: string[] = [];
  let names = Array.from({ length: 20 }, (_, index) => `r${index}`);
  let active = "one";
  let exits = 0;
  const search = new SearchBar(getTheme, { placeholder: "Search" });
  const group = new TabGroup(getTheme, {
    tabs: [
      { id: "one", title: "One", children: [list(() => names, pressed)] },
      {
        id: "two",
        title: "Two",
        children: [
          search,
          new Header(getTheme, {
            title: "Head",
            onPress: () => pressed.push("head"),
          }),
        ],
        search,
      },
    ],
    getActive: () => active,
    onSelect: (id) => (active = id),
    onExit: () => exits++,
    getHeight: () => 14,
  });
  const [, one, two] = group.children as unknown as ScrollView[];
  const draw = () => {
    const page = active === "one" ? one! : two!;
    const lines = page.render(30);
    page.updateLayout(lines.length, 10, () => {});
    return lines;
  };
  assert.deepEqual(selected(draw()), []);
  group.focused = true;
  assert.deepEqual(selected(draw()), ["r0"]);
  for (let count = 0; count < 12; count++) group.handleInput(DOWN);
  assert.deepEqual(selected(draw()), ["r12"]);
  assert.equal(one!.scrollTop, 3);
  names = names.slice(0, 5); // The row it was on is gone.
  assert.deepEqual(selected(draw()), ["r4"]);
  group.handleInput(ENTER);

  group.handleInput("\t");
  draw();
  assert.equal(search.focused, true);
  group.handleInput("x");
  assert.equal(search.text, "x");
  draw();
  group.handleInput(ENTER);
  assert.deepEqual(pressed, ["r4", "head"]);
  group.handleInput(ESCAPE);
  assert.equal(exits, 0);
  group.handleInput(ESCAPE);
  assert.equal(exits, 1);
  group.focused = false;
  draw();
  assert.equal(search.focused, false);
});

test("a reader goes into pages and back to where it was", () => {
  let closed = 0;
  const reader = new Reader(getTheme, {
    page: (open) => ({
      title: "Root",
      children: [
        new Rows(getTheme, () =>
          ["a", "b"].map((name) => ({
            lines: [name],
            onPress: () =>
              open({
                title: `Page ${name}`,
                children: [new Paragraph(() => ["text"])],
              }),
          }))
        ),
      ],
    }),
    getHeight: () => 30,
    onClose: () => closed++,
  });
  const text = () => plain(reader, 40).join("\n");
  assert.match(text(), /Root[\s\S]*enter open {3}esc close/);
  reader.handleInput(DOWN);
  reader.handleInput(ENTER);
  assert.match(text(), /Page b[\s\S]*text[\s\S]*scroll {3}esc back/);
  reader.handleInput(ESCAPE);
  assert.match(text(), /Root/);
  assert.deepEqual(selected(reader.render(40)), ["b"]);
  reader.handleMouse(mouse({ x: 5, y: 3, width: 40 }));
  assert.match(text(), /Page a/);
  reader.handleInput("\x1b[D"); // Left goes back too.
  reader.handleInput(ESCAPE);
  assert.equal(closed, 1);
});
