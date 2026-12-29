/** Everything the model is sent: by kind, then item by item, down to the text. */
import type {
  ContextUsage,
  ExtensionContext,
  Theme,
  ThemeColor,
} from "@earendil-works/pi-coding-agent";

import type {
  Context,
  Kind,
  Part,
  Piece,
} from "../../../pi-context/src/api.ts";
import { cleanLine, percent, plural, tokens } from "../core/format.ts";
import {
  Fg,
  type OpenPage,
  type Page,
  Paragraph,
  Rows,
  Stack,
  fact,
  heat,
  spread,
  stackedMeter,
} from "../kit/index.ts";
import { callTarget, toolLabel } from "../transcript/describe.ts";
import { textPage } from "./read.ts";

const KINDS: Record<Kind, { name: string; color: ThemeColor }> = {
  system: { name: "System prompt", color: "syntaxKeyword" },
  instructions: { name: "Instruction files", color: "syntaxVariable" },
  skills: { name: "Skills", color: "syntaxOperator" },
  tools: { name: "Tool definitions", color: "syntaxType" },
  user: { name: "Your messages", color: "syntaxFunction" },
  replies: { name: "Replies", color: Fg.Text },
  thinking: { name: "Thinking", color: Fg.Dim },
  calls: { name: "Tool calls", color: "syntaxNumber" },
  results: { name: "Tool results", color: Fg.Accent },
  summaries: { name: "Summaries", color: Fg.Error },
  extensions: { name: "Added by extensions", color: Fg.Muted },
};

export function contextPage(
  session: ExtensionContext,
  parts: readonly Part[],
  context: Context,
  open: OpenPage
): Page {
  const getTheme = () => session.ui.theme;
  const window = session.getContextUsage();
  const used = parts.reduce((sum, part) => sum + part.tokens, 0);
  const size = window?.contextWindow ?? used;

  const overview = new Rows(getTheme, (width) => {
    const theme = getTheme();
    const free = Math.max(0, size - used);
    const sizes = [
      ...parts.map(({ kind, tokens }) => ({
        size: tokens,
        color: KINDS[kind].color,
      })),
      { size: free, color: Fg.BorderMuted },
    ];
    return [
      { lines: [windowLine(theme, window, width)] },
      { lines: [stackedMeter(theme, sizes, width), ""] },
      ...parts.map((part) => {
        const { name, color } = KINDS[part.kind];
        const title = `${theme.fg(color, "■")} ${theme.fg(Fg.Text, name)}`;
        return {
          lines: [sizeLine(theme, title, part.tokens, size, width)],
          onPress: () => open(partPage(session, part, open)),
        };
      }),
      {
        lines: [
          sizeLine(theme, theme.fg(Fg.Muted, "□ Free"), free, size, width),
        ],
      },
    ];
  });
  const totals = new Rows(getTheme, (width) => [
    { lines: totalLines(getTheme(), context, width) },
  ]);
  return {
    title: "Context",
    children: [new Stack([overview, totals], { gap: 1 })],
  };
}

function windowLine(
  theme: Theme,
  window: ContextUsage | undefined,
  width: number
): string {
  const full =
    window?.percent == null
      ? "Size known after the next reply"
      : heat(
          theme,
          window.percent / 100
        )(`${percent(window.percent / 100)} full`);
  const count = `${tokens(window?.tokens)} of ${tokens(window?.contextWindow)}`;
  return spread(theme.fg(Fg.Text, full), theme.fg(Fg.Muted, count), width);
}

/** A name, its tokens and its share, in the same columns everywhere. */
function sizeLine(
  theme: Theme,
  name: string,
  size: number,
  whole: number,
  width: number
): string {
  const share = whole ? size / whole : 0;
  const shown = share > 0 && share < 0.001 ? "<0.1%" : percent(share, 1);
  const numbers = `${`~${tokens(size)}`.padStart(9)}${shown.padStart(8)}`;
  return spread(name, theme.fg(Fg.Muted, numbers), width);
}

function partPage(session: ExtensionContext, part: Part, open: OpenPage): Page {
  const getTheme = () => session.ui.theme;
  const { name } = KINDS[part.kind];
  const note = `${plural(part.pieces.length, "item")}, largest first. Percentages are of ${name.toLowerCase()}.`;
  const pieces = new Rows(getTheme, (width) =>
    part.pieces.map((piece) => {
      const title = pieceName(piece, part.kind, session.cwd);
      const drawn = getTheme().fg(Fg.Text, title);
      return {
        lines: [sizeLine(getTheme(), drawn, piece.tokens, part.tokens, width)],
        onPress: () => open(textPage(getTheme, title, piece.text)),
      };
    })
  );
  return {
    title: name,
    children: [
      new Stack(
        [new Paragraph(() => [getTheme().fg(Fg.Muted, note)]), pieces],
        { gap: 1 }
      ),
    ],
  };
}

function pieceName({ name, call }: Piece, kind: Kind, cwd: string): string {
  if (!call) return cleanLine(kind === "tools" ? toolLabel(name) : name);
  const target = callTarget(
    { id: "", ...call, running: false, failed: false },
    cwd
  );
  return `${toolLabel(call.name)} ${target}`.trim();
}

function totalLines(
  theme: Theme,
  { usage, compactions }: Context,
  width: number
): string[] {
  const facts: Array<[string, string]> = [
    ["Uncached input", tokens(usage.input)],
    ["Cache read", tokens(usage.cacheRead)],
    ["Cache write", tokens(usage.cacheWrite)],
    ["Cache hit rate", percent(usage.cacheRate, 1)],
    ["Output", tokens(usage.output)],
    [
      "Speed of last reply",
      usage.rate ? `${usage.rate.toFixed(1)} tokens/s` : "-",
    ],
    ["Cost", usage.cost ? `$${usage.cost.toFixed(3)}` : "-"],
    ["Compactions", String(compactions)],
  ];
  return [
    theme.bold(theme.fg(Fg.Text, "This session")),
    ...facts.map(([name, value]) => fact(theme, width, name, value)),
  ];
}
