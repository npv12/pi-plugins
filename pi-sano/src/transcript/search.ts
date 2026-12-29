/** Finding calls by what they did. */
import { clean } from "../core/format.ts";
import { callLabel, callTarget, toolOutput } from "./describe.ts";
import type { Call } from "./groups.ts";

export interface Found {
  call: Call;
  /** The line that matched, when the match is not visible in the call's own row. */
  line?: string;
}

/** Newest first. Every word must be somewhere in the call: its name, target, input or output. "failed" finds failures. */
export function searchCalls(
  calls: Iterable<Call>,
  words: readonly string[],
  cwd: string
): Found[] {
  if (!words.length) return [...calls].reverse().map((call) => ({ call }));
  const found: Found[] = [];
  for (const call of calls) {
    const state = call.failed ? " failed" : "";
    const row = `${callLabel(call)} ${callTarget(call, cwd)}${state}`;
    const lower = row.toLowerCase();
    const hidden = words.filter((word) => !lower.includes(word));
    if (!hidden.length) {
      found.push({ call });
      continue;
    }
    const text = textOf(call);
    if (!hidden.every((word) => text.lower.includes(word))) continue;
    const line = text.lines.find((each) =>
      each.toLowerCase().includes(hidden[0]!)
    );
    found.push({ call, line: line?.trim() });
  }
  return found.reverse();
}

interface Text {
  result: unknown;
  args: unknown;
  lines: string[];
  lower: string;
}

/** Outputs can be long and the list is drawn often, so each is prepared once. */
const texts = new WeakMap<Call, Text>();

function textOf(call: Call): Text {
  const { result, args } = call;
  const known = texts.get(call);
  if (known?.result === result && known?.args === args) return known!;
  const all = `${clean(stringsIn(args).join("\n"))}\n${toolOutput(call)}`;
  const text = {
    result,
    args,
    lines: all.split("\n"),
    lower: all.toLowerCase(),
  };
  texts.set(call, text);
  return text;
}

function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object"
    ? Object.values(value).flatMap(stringsIn)
    : [];
}
