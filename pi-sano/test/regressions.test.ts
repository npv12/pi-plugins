/** Bugs that were found by reading, each with what went wrong. */
import type { Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import test from "node:test";

import { diffPage } from "../src/dialogs/diff.ts";
import {
  type Element,
  Paragraph,
  Rows,
  SearchBar,
  Stack,
  TabGroup,
  around,
  fitPath,
  stackedMeter,
} from "../src/kit/index.ts";
import { firstErrorLine, toolOutput } from "../src/transcript/describe.ts";
import { type Call, Groups } from "../src/transcript/groups.ts";
import { fakeTheme, plain } from "./helpers.ts";

const theme = fakeTheme();
const getTheme = () => theme;
const settle = () => new Promise(setImmediate);

function openTab(children: Element[], search?: SearchBar) {
  const group = new TabGroup(getTheme, {
    tabs: [{ id: "one", title: "One", children, search }],
    getActive: () => "one",
    onSelect: () => {},
    getHeight: () => 14,
  });
  const scroll = (
    group as unknown as {
      activePage: { scroll: import("@earendil-works/pi-tui").ScrollView };
    }
  ).activePage.scroll;
  const draw = () => {
    const lines = scroll.render(30);
    scroll.updateLayout(lines.length, 10, () => {});
    return lines.map(stripTerminalSequences);
  };
  return { group, scroll, draw };
}

test("the keyboard starts on a row that is on screen", () => {
  const pressed: number[] = [];
  const rows = new Rows(getTheme, () =>
    Array.from({ length: 40 }, (_, row) => ({
      lines: [`row ${row}`],
      onPress: () => pressed.push(row),
    }))
  );
  const { group, scroll, draw } = openTab([rows]);
  draw();
  scroll.scrollTo(20);
  group.focused = true;
  draw();
  group.handleInput("\r");
  assert.equal(scroll.scrollTop, 20);
  assert.ok(pressed[0]! >= 20 && pressed[0]! < 30, `pressed ${pressed[0]}`);
});

test("a row that was hidden does not come back focused beside another", () => {
  let visible = true;
  let count = 4;
  const list = new Rows(getTheme, () =>
    Array.from({ length: count }, () => ({ lines: ["row"], onPress() {} }))
  );
  const other = new Rows(getTheme, () => [{ lines: ["other"], onPress() {} }]);
  const stack = new Stack([
    new Stack([list], { isVisible: () => visible }),
    other,
  ]);
  const { group, draw } = openTab([stack]);
  const focused = () => stack.stops().filter((stop) => stop.focused).length;
  group.focused = true;
  draw();
  for (let step = 0; step < 3; step++) group.handleInput("\x1b[B");
  count = 2;
  draw();
  count = 4;
  draw();
  assert.equal(focused(), 1);
  visible = false;
  draw();
  visible = true;
  draw();
  assert.equal(focused(), 1);
});

test("moving the cursor in a search leaves the results where they are", () => {
  const search = new SearchBar(getTheme, { placeholder: "Search" });
  const text = new Paragraph(() => new Array<string>(40).fill("line"));
  const { group, scroll, draw } = openTab([search, text], search);
  group.focused = true;
  draw();
  group.handleInput("a");
  draw();
  scroll.scrollTo(8);
  group.handleInput("\x1b[D");
  assert.equal(scroll.scrollTop, 8);
  group.handleInput("b");
  assert.equal(scroll.scrollTop, 0);
});

test("bars and shortened text never get wider than their room", () => {
  const parts = Array.from({ length: 12 }, () => ({
    size: 1,
    color: "text" as const,
  }));
  for (const width of [0, 1, 5, 12, 30]) {
    assert.equal(visibleWidth(stackedMeter(theme, parts, width)), width);
  }
  for (const width of [-1, 0, 1, 2, 3, 4, 8]) {
    const fitted = fitPath("src/kit/rows.ts", width);
    assert.ok(visibleWidth(fitted) <= Math.max(0, width), `${width} ${fitted}`);
  }
  const line = `${"🙂".repeat(20)} timeout ${"🙂".repeat(20)}`;
  for (const width of [16, 17]) {
    const shown = around(line, ["timeout"], width);
    assert.ok(
      !/\p{Surrogate}/u.test(shown) && shown.includes("timeout"),
      shown
    );
    assert.ok(visibleWidth(shown) <= width);
  }
  assert.ok(around("the start of it", ["zzz"], 8).startsWith("the"));
});

test("a script without output shows nothing instead of Pi's header", () => {
  const script = (text: string): Call => ({
    id: "a",
    name: "codemode",
    args: {},
    running: false,
    failed: true,
    result: { content: [{ type: "text", text }], details: undefined },
  });
  const header = "Script failed\nWall time 0.1 seconds\nOutput:\n";
  assert.equal(toolOutput(script(header)), "");
  assert.equal(firstErrorLine(script(header)), "failed");
  assert.equal(toolOutput(script(`${header}\n  a\n`)), "  a");
});

test("what a compaction took away stays away when Pi redraws it", () => {
  const report = {
    id: "report",
    name: "finished",
    target: "Audit",
    text: "",
    failed: false,
    did: () => "1 agent finished",
  };
  const groups = new Groups([{ customType: "done", read: () => [report] }]);
  groups.redraw(() => {
    groups.see("old", "read", {});
    groups.report("done", {});
  });
  assert.equal(groups.byId.size, 0);
  const live = groups.see("live", "bash", {});
  assert.equal(groups.groupFor(live, "low")?.leader, live);
});

test("a diff follows a change of theme", async () => {
  let now: Theme = theme;
  const { children } = diffPage(() => now, "a.ts", "+new");
  const page = new Stack(children);
  const before = page.render(20)[0];
  now = Object.assign(Object.create(theme), {
    fg: (_color: string, text: string) => `\x1b[35m${text}\x1b[39m`,
  }) as Theme;
  await settle();
  assert.notEqual(page.render(20)[0], before);
  assert.deepEqual(plain(page, 20), ["+new"]);
});
