/** The recap, then what was done for each prompt, newest first. A prompt opens into its calls. */
import type { ThemeColor } from "@earendil-works/pi-coding-agent";
import {
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";

import { type App, toggleExpanded } from "../../app/app.ts";
import { plural } from "../../core/format.ts";
import {
  type Element,
  Fg,
  Paragraph,
  type Row,
  Rows,
  SearchBar,
  Stack,
  around,
  fitPath,
  highlight,
  spread,
} from "../../kit/index.ts";
import {
  callLabel,
  callTarget,
  linesChanged,
  summarizeCalls,
} from "../../transcript/describe.ts";
import type { Call } from "../../transcript/groups.ts";
import { type Found, searchCalls } from "../../transcript/search.ts";
import { recapSection } from "./recap.ts";

const MAX_PROMPTS = 20;
const MAX_FOUND = 100;
/** Fits the common tools. A longer name uses some of its own target's room. */
const LABEL_WIDTH = 6;
const INDENT = "  ";
const SHOWS_PATH = new Set(["read", "ls", "edit", "write"]);

export function activityTab(app: App): {
  children: Element[];
  search: SearchBar;
} {
  const { getTheme, groups } = app;
  const cwd = () => app.session?.cwd ?? "";
  const hasCalls = () => groups.byId.size > 0;
  /** Asked for several times while one frame is drawn, so it is kept until that is done. */
  let found: Found[] | undefined;
  const find = (): Found[] => {
    if (!found) {
      found = searchCalls(groups.byId.values(), search.words, cwd());
      queueMicrotask(() => (found = undefined));
    }
    return found;
  };

  const search: SearchBar = new SearchBar(getTheme, {
    placeholder: "Search activity",
    getAside: () => (search.words.length ? `${find().length} found` : ""),
    onChange: () => (found = undefined),
    onFocus: app.actions.focusSidebar,
  });
  const prompts = new Rows(getTheme, (width) => {
    const { words } = search;
    const shown = words.length
      ? byPrompt(find().slice(0, MAX_FOUND))
      : byPrompt(find()).slice(0, MAX_PROMPTS);
    return shown.flatMap((items, index) => [
      ...(index ? [{ lines: [""] }] : []),
      ...(words.length
        ? foundRows(app, items, words, width)
        : promptRows(app, items, width)),
    ]);
  });
  const note = new Paragraph(() => {
    const text = noteFor(hasCalls(), find(), search.words.length > 0);
    return text ? [getTheme().fg(Fg.Muted, text)] : [];
  });
  return {
    children: [
      new Stack([recapSection(app)], {
        isVisible: () => !search.words.length,
      }),
      new Stack([search], { isVisible: hasCalls }),
      prompts,
      note,
    ],
    search,
  };
}

function noteFor(
  hasCalls: boolean,
  found: readonly Found[],
  isSearching: boolean
): string {
  if (!hasCalls) return "What the agent does will be listed here.";
  if (!found.length) return "Nothing matches. Try another word.";
  if (isSearching) {
    return found.length > MAX_FOUND
      ? `Showing the latest ${MAX_FOUND}. Add a word to narrow it down.`
      : "";
  }
  const earlier = byPrompt(found).length - MAX_PROMPTS;
  return earlier > 0
    ? `${plural(earlier, "earlier prompt")}. Search to find them.`
    : "";
}

/** Calls that followed the same prompt, together. */
function byPrompt(found: readonly Found[]): Found[][] {
  const prompts: Found[][] = [];
  for (const item of found) {
    const last = prompts.at(-1);
    if (last && last[0]!.call.prompt === item.call.prompt) last.push(item);
    else prompts.push([item]);
  }
  return prompts;
}

/** The prompt, what was done in a few words, and the calls once opened. */
function promptRows(app: App, items: readonly Found[], width: number): Row[] {
  const theme = app.getTheme();
  const calls = items.map(({ call }) => call);
  // The first call stays the first, however many follow.
  const key = calls.at(-1)!;
  const toggle = () => toggleExpanded(app, key);
  const failed = calls.filter((call) => call.failed).length;
  const did = [
    theme.fg(Fg.Muted, summarizeCalls([...calls].reverse())),
    ...(failed ? [theme.fg(Fg.Error, `${failed} failed`)] : []),
  ].join(theme.fg(Fg.Muted, " · "));
  // What is running always shows.
  const shown = app.expanded.has(key)
    ? items
    : items.filter(({ call }) => call.running);
  const summary = wrapTextWithAnsi(did, width - INDENT.length);
  return [
    { lines: [heading(app, items, width)] },
    { lines: summary.map((line) => INDENT + line), onPress: toggle },
    ...callRows(app, shown, [], width),
  ];
}

function foundRows(
  app: App,
  items: readonly Found[],
  words: readonly string[],
  width: number
): Row[] {
  return [
    { lines: [heading(app, items, width)] },
    ...callRows(app, items, words, width),
  ];
}

/** What you asked for, with the lines added and removed. */
function heading(
  { getTheme }: App,
  items: readonly Found[],
  width: number
): string {
  const theme = getTheme();
  const title = items[0]!.call.prompt?.text || "No prompt";
  const stats = items.map(({ call }) => linesChanged(call));
  const added = stats.reduce((sum, each) => sum + each.added, 0);
  const removed = stats.reduce((sum, each) => sum + each.removed, 0);
  const changed =
    added || removed
      ? `  ${theme.fg(Fg.Success, `+${added}`)} ${theme.fg(Fg.Error, `-${removed}`)}`
      : "";
  return spread(theme.bold(theme.fg(Fg.Text, title)), changed, width);
}

function callRows(
  app: App,
  items: readonly Found[],
  words: readonly string[],
  width: number
): Row[] {
  const widest = Math.max(
    0,
    ...items.map(({ call }) => visibleWidth(callLabel(call)))
  );
  const column = Math.min(LABEL_WIDTH, widest);
  return items.map(({ call, line }) => ({
    lines: callLines(app, call, line, words, column, width - INDENT.length).map(
      (each) => INDENT + each
    ),
    onPress: () => app.actions.showCall(call),
  }));
}

/** A red name means it failed. A match in the output gets its own line. */
function callLines(
  { getTheme, session }: App,
  call: Call,
  line: string | undefined,
  words: readonly string[],
  column: number,
  width: number
): string[] {
  const theme = getTheme();
  const mark = (color: ThemeColor, text: string) =>
    highlight(
      text,
      words,
      (match) => theme.fg(Fg.Accent, theme.underline(match)),
      (rest) => theme.fg(color, rest)
    );
  const label = callLabel(call).padEnd(column);
  const state = call.running ? "  running" : "";
  const room = width - visibleWidth(label) - 2;
  const target = callTarget(call, session?.cwd ?? "");
  const shown = SHOWS_PATH.has(call.name)
    ? fitPath(target, room - state.length)
    : truncateToWidth(target, room - state.length, "...");
  const name = mark(call.failed ? Fg.Error : Fg.Text, label);
  const row = `${name}  ${spread(mark(Fg.Muted, shown), theme.fg(Fg.Warning, state), room)}`;
  if (!line) return [row];
  const match = mark(Fg.Dim, around(line, words, room));
  return [row, " ".repeat(width - room) + match];
}
