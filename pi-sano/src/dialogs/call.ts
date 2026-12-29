/** A tool call in full: how it went, a long command or script, and its diff or output. */
import {
  type ExtensionContext,
  type Theme,
  highlightCode,
  renderDiff,
} from "@earendil-works/pi-coding-agent";

import { clean, duration } from "../core/format.ts";
import { Fg, type Page, Paragraph } from "../kit/index.ts";
import {
  callLabel,
  callTarget,
  diffOf,
  scriptCalls,
  toolLabel,
  toolOutput,
} from "../transcript/describe.ts";
import type { Call } from "../transcript/groups.ts";

/** Reads the call again on every draw, so one that is running fills in. */
export function callPage({ ui, cwd }: ExtensionContext, call: Call): Page {
  return {
    title: `${callLabel(call)} ${callTarget(call, cwd)}`.trim(),
    children: [new Paragraph(() => callLines(ui.theme, call))],
  };
}

export function callLines(theme: Theme, call: Call): string[] {
  const [color, state] = call.running
    ? ([Fg.Warning, "Running"] as const)
    : call.failed
      ? ([Fg.Error, "Failed"] as const)
      : ([Fg.Success, "Done"] as const);
  const time =
    call.ms === undefined ? "" : theme.fg(Fg.Dim, ` in ${duration(call.ms)}`);
  return [
    theme.fg(color, state) + time,
    "",
    ...commandLines(theme, call),
    ...scriptLines(theme, call),
    ...resultLines(theme, call),
  ];
}

const textOf = (value: unknown): string =>
  typeof value === "string" ? clean(value) : "";

/** The title has a command's first line; longer ones are repeated in full. */
function commandLines(theme: Theme, { args }: Call): string[] {
  const command = textOf(args.command);
  if (!command.includes("\n")) return [];
  return [...command.split("\n").map((line) => theme.fg(Fg.Muted, line)), ""];
}

/** The code, then the tools it called. */
function scriptLines(theme: Theme, call: Call): string[] {
  if (call.name !== "codemode") return [];
  const code = highlightCode(textOf(call.args.code).trim(), "javascript");
  const calls = scriptCalls(call).map(
    ({ name, args, status, durationMs, error }) => {
      const state =
        status === "ok"
          ? theme.fg(Fg.Dim, duration(durationMs))
          : status === "error"
            ? theme.fg(Fg.Error, clean(error ?? "failed"))
            : theme.fg(Fg.Warning, status);
      return `${theme.fg(Fg.Text, toolLabel(name))} ${theme.fg(Fg.Muted, clean(args))}  ${state}`;
    }
  );
  return [...code, "", ...(calls.length ? [...calls, ""] : [])];
}

function resultLines(theme: Theme, call: Call): string[] {
  const diff = diffOf(call);
  if (diff) {
    const filePath =
      typeof call.args.path === "string" ? call.args.path : undefined;
    return renderDiff(diff, { filePath }).split("\n");
  }
  // What was saved says more than "saved".
  const saves =
    call.name === "write" ||
    (call.name === "memory" && Boolean(call.args.content));
  const text =
    saves && !call.failed ? textOf(call.args.content) : toolOutput(call);
  return text
    .split("\n")
    .map((line) => theme.fg(call.failed ? Fg.Error : Fg.Text, line));
}
