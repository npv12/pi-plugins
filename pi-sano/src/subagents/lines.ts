/** Draws a subagent's conversation. Calls open in place. */
import { type Theme, getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import {
  Markdown,
  truncateToWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";

import { TranscriptMode } from "../core/config.ts";
import { clean, plural } from "../core/format.ts";
import { callLines } from "../dialogs/call.ts";
import type { Messages } from "../integrations/pi-subagents/conversation.ts";
import { type Run, isActive } from "../integrations/pi-subagents/runs.ts";
import { Fg } from "../kit/index.ts";
import {
  callLabel,
  callTarget,
  firstErrorLine,
  linesChanged,
  summarizeCalls,
} from "../transcript/describe.ts";
import {
  type Call,
  Groups,
  type SessionMessage,
} from "../transcript/groups.ts";

/** One line, and what clicking it does. */
export interface Line {
  text: string;
  onPress?: () => void;
}

/** Longer output is cut here until you ask for the rest. */
const MAX_OUTPUT = 30;

export interface View {
  theme: Theme;
  width: number;
  cwd: string;
  /** What is open, by call id. */
  opened: Set<string>;
  /** Kept per message: this is drawn again on every key and every second. */
  drawn: WeakMap<object, Markdown>;
}

export function conversationLines(
  view: View,
  run: Run,
  messages: Messages,
  unread: string[]
): Line[] {
  const { theme, width } = view;
  const groups = new Groups();
  for (const message of messages) groups.message(message as SessionMessage);
  // One that was stopped can leave calls without a result.
  if (!isActive(run)) groups.settle();
  const rows = messages.flatMap((message): Line[] => {
    if (message.role === "user") return said(view, textOf(message.content));
    if (message.role !== "assistant") return [];
    return message.content.flatMap((block): Line[] => {
      if (block.type === "text" && block.text.trim())
        return [
          { text: "" },
          ...markdown(view, block, block.text.trim()).map((text) => ({
            text,
          })),
        ];
      return block.type === "toolCall" ? callRows(view, groups, block.id) : [];
    });
  });
  if (!rows.length) {
    const nothing =
      run.status === "queued"
        ? "Waiting for another one to finish."
        : (run.result ?? "Starting.");
    rows.push(
      { text: "" },
      ...wrapTextWithAnsi(theme.fg(Fg.Muted, clean(nothing)), width).map(
        (text) => ({ text })
      )
    );
  }
  if (run.error)
    rows.push(
      { text: "" },
      ...wrapTextWithAnsi(theme.fg(Fg.Error, clean(run.error)), width).map(
        (text) => ({ text })
      )
    );
  return [
    ...rows.slice(1),
    ...unread.flatMap((text) => [
      ...said(view, text),
      {
        text: theme.fg(Fg.Dim, "  Sent. It reads this after its current step."),
      },
    ]),
  ];
}

export function textOf(
  content: string | ReadonlyArray<{ type: string; text?: string }>
): string {
  return typeof content === "string"
    ? content
    : content.map(({ text = "" }) => text).join("");
}

/** Your side of the conversation, with the same bar as in the main one. */
function said({ theme, width }: View, text: string): Line[] {
  return [
    { text: "" },
    ...wrapTextWithAnsi(theme.fg(Fg.Text, clean(text)), width - 2).map(
      (line) => ({ text: `${theme.fg(Fg.Accent, "│")} ${line}` })
    ),
  ];
}

/** Consecutive calls are one line that opens into all of them, as in the main transcript. */
function callRows(view: View, groups: Groups, id: string): Line[] {
  const { theme, opened } = view;
  const call = groups.byId.get(id)!;
  const all = groups.groupFor(call, TranscriptMode.Low)?.calls ?? [call];
  if (all[0] !== call) return [];
  if (all.length === 1) return [{ text: "" }, ...oneCall(view, call, "")];
  const key = `group ${call.id}`;
  const failed = all.filter((each) => each.failed).length;
  const summary = `${mark(view, key)} ${theme.fg(Fg.Muted, summarizeCalls(all))}${failed ? `  ${theme.fg(Fg.Error, `${failed} failed`)}` : ""}`;
  return [
    { text: "" },
    { text: summary, onPress: toggle(view, key) },
    ...(opened.has(key)
      ? all.flatMap((each) => oneCall(view, each, "  "))
      : []),
  ];
}

function oneCall(view: View, call: Call, indent: string): Line[] {
  const { theme, width, cwd, opened } = view;
  const { added, removed } = linesChanged(call);
  const size =
    added || removed
      ? `  ${theme.fg(Fg.Success, `+${added}`)} ${theme.fg(Fg.Error, `-${removed}`)}`
      : "";
  const name = theme.fg(call.failed ? Fg.Error : Fg.Text, callLabel(call));
  const state = call.running
    ? theme.fg(Fg.Warning, "running")
    : call.failed
      ? theme.fg(Fg.Error, firstErrorLine(call))
      : "";
  const row = {
    text: truncateToWidth(
      `${indent}${mark(view, call.id)} ${name} ${theme.fg(Fg.Muted, callTarget(call, cwd))}  ${state}${size}`,
      width,
      "..."
    ),
    onPress: toggle(view, call.id),
  };
  if (!opened.has(call.id)) return [row];

  const inside = `${indent}    `;
  const lines = callLines(theme, call).flatMap((line) =>
    line ? wrapTextWithAnsi(line, width - inside.length) : [""]
  );
  const all = `all ${call.id}`;
  const shown = opened.has(all) ? lines : lines.slice(0, MAX_OUTPUT);
  const rest = lines.length - shown.length;
  return [
    row,
    ...shown.map((line) => ({ text: inside + line })),
    ...(rest
      ? [
          {
            text:
              inside + theme.fg(Fg.Accent, `View ${plural(rest, "more line")}`),
            onPress: toggle(view, all),
          },
        ]
      : []),
  ];
}

const mark = ({ theme, opened }: View, key: string): string =>
  theme.fg(Fg.Dim, opened.has(key) ? "▾" : "▸");

const toggle =
  ({ opened }: View, key: string) =>
  () => {
    if (!opened.delete(key)) opened.add(key);
  };

function markdown(
  { drawn, width }: View,
  owner: object,
  text: string
): readonly string[] {
  let view = drawn.get(owner);
  if (!view)
    drawn.set(owner, (view = new Markdown(text, 0, 0, getMarkdownTheme())));
  view.setText(text);
  return view.render(width);
}
