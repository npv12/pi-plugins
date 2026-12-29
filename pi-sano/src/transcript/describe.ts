/** Tool calls in a few words: what ran, on what, and how it went. */
import { clean, cleanLine, plural, shortPath } from "../core/format.ts";
import type { Call } from "./groups.ts";

const MAX_SUMMARY_TOOLS = 4;
const PREFERRED_TARGET_KEYS = [
  "path",
  "file_path",
  "command",
  "pattern",
  "description",
  "agent_id",
  "query",
  "url",
  "message",
];

export function toolLabel(name: string): string {
  if (name === "codemode") return "script";
  return name.startsWith("mcp__") ? name.split("__").slice(1).join(" ") : name;
}

function firstLineOf(value: unknown, cwd: string): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const first = String(value)
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return first ? cleanLine(shortPath(first, cwd)) : "";
}

/** Agents start most commands with a folder change, which would hide what they run. */
const LEADING_CD = /^\s*cd\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:&&|;|\n)\s*/;

export function toolTarget(args: Record<string, unknown>, cwd: string): string {
  for (const key of PREFERRED_TARGET_KEYS) {
    const value = args[key];
    const found = firstLineOf(
      key === "command" && typeof value === "string"
        ? value.replace(LEADING_CD, "")
        : value,
      cwd
    );
    if (found) return found;
  }
  for (const value of Object.values(args)) {
    const found = firstLineOf(value, cwd);
    if (found) return found;
  }
  return "";
}

/** What a call acts on: a path, a pattern, a command. */
export function callTarget(call: Call, cwd: string): string {
  const { name, args } = call;
  if (name === "memory") return cleanLine(memoryTarget(args));
  if (name === "codemode") return cleanLine(scriptTarget(call));
  if (name === "grep" || name === "find") {
    const path = toolTarget({ path: args.path }, cwd);
    const pattern = toolTarget({ pattern: args.pattern }, cwd);
    return path && path !== "." ? `${pattern} in ${path}` : pattern;
  }
  return toolTarget(args, cwd);
}

/** Its tool, or "image" when that is what came back. */
export const callLabel = (call: Call): string =>
  imagesIn(call).length ? "image" : toolLabel(call.name);

const times = (count: number): string => (count > 1 ? ` ${count} times` : "");

/** What each tool did, for a group: "read 3 files". Others are named with a count. */
const DID: Record<string, (count: number) => string> = {
  read: (count) => `read ${plural(count, "file")}`,
  image: (count) => `viewed ${plural(count, "image")}`,
  grep: (count) => `searched ${plural(count, "pattern")}`,
  find: (count) => `searched ${plural(count, "path")}`,
  ls: (count) => `listed ${plural(count, "folder")}`,
  bash: (count) => `ran ${plural(count, "command")}`,
  edit: (count) => `made ${plural(count, "edit")}`,
  write: (count) => `wrote ${plural(count, "file")}`,
  script: (count) => `ran ${plural(count, "script")}`,
  Agent: (count) => `started ${plural(count, "agent")}`,
  "searched memory": (count) => `searched memory${times(count)}`,
  "read memory": (count) => `read memory${times(count)}`,
  "updated memory": (count) => `updated memory${times(count)}`,
};

export function summarizeCalls(calls: readonly Call[]): string {
  const counts = new Map<string, number>();
  const words = { ...DID };
  for (const call of calls) {
    const kind =
      call.name === "memory"
        ? `${memoryVerb(call.args)} memory`
        : callLabel(call);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (call.did) words[kind] = call.did;
  }
  const parts = [...counts].map(
    ([kind, count]) => words[kind]?.(count) ?? `used ${kind}${times(count)}`
  );
  const shown = parts.slice(0, MAX_SUMMARY_TOOLS);
  const extra = parts.length - shown.length;
  if (extra) shown.push(`+${plural(extra, "other")}`);
  const text = shown.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Pi puts this before what a script returned. */
const SCRIPT_HEADER =
  /^Script (?:completed|failed)\nWall time [\d.]+ seconds\nOutput:\n*/;

export function toolOutput(call: Call): string {
  const text = clean(
    (call.result?.content ?? [])
      .flatMap((block) =>
        block.type === "text" && block.text ? [block.text] : []
      )
      .join("\n")
  );
  const isScript = call.name === "codemode";
  return (isScript ? text.replace(SCRIPT_HEADER, "") : text).trimEnd();
}

export function firstErrorLine(call: Call): string {
  return (
    toolOutput(call)
      .split("\n")
      .find((line) => line.trim() && line !== "Script error:") ?? "failed"
  );
}

export function imagesIn(
  call: Call
): Array<{ data: string; mimeType: string }> {
  return (call.result?.content ?? []).flatMap((block) =>
    block.type === "image" ? [block] : []
  );
}

/** Lines an edit added and removed, from the diff Pi keeps with it. */
export function linesChanged(call: Call): { added: number; removed: number } {
  const lines = diffOf(call).split("\n");
  return {
    added: lines.filter((line) => /^\+\s*\d/.test(line)).length,
    removed: lines.filter((line) => /^-\s*\d/.test(line)).length,
  };
}

export function diffOf(call: Call): string {
  const { diff } = (call.result?.details ?? {}) as { diff?: unknown };
  return typeof diff === "string" ? diff : "";
}

/** A tool that a codemode script called, as Pi reports it. */
export interface ScriptCall {
  name: string;
  args: string;
  status: "running" | "ok" | "error" | "cancelled";
  durationMs?: number;
  error?: string;
}

export function scriptCalls(call: Call): ScriptCall[] {
  const { calls } = (call.result?.details ?? {}) as { calls?: ScriptCall[] };
  return call.name === "codemode" ? (calls ?? []) : [];
}

/** "read ×3, memory", or the first line of code when it called nothing. */
function scriptTarget(call: Call): string {
  const counts = new Map<string, number>();
  for (const { name } of scriptCalls(call)) {
    const label = toolLabel(name);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  if (counts.size) {
    return [...counts]
      .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
      .join(", ");
  }
  const code = typeof call.args.code === "string" ? call.args.code : "";
  const lines = code.split("\n").map((line) => line.trim());
  return lines.find((line) => line && !line.startsWith("//")) ?? "";
}

/** pi-memory has one tool that does several things. */
function memoryVerb({ action }: Call["args"]): string {
  if (action === "search") return "searched";
  return action === "read" || action === "list" ? "read" : "updated";
}

/** "search kitsune in 2026-12", "read daily 2026-12-24", "update project orbit" */
function memoryTarget(args: Call["args"]): string {
  const text = (key: string) =>
    typeof args[key] === "string" ? (args[key] as string) : "";
  const action = text("action");
  const period = text("period");
  if (action === "search") {
    return `search ${text("query")}${period ? ` in ${period}` : ""}`;
  }
  const target = text("type") || text("target"); // Its name in older sessions.
  const which =
    target === "daily"
      ? text("date")
      : target === "project"
        ? text("projectName")
        : period;
  return [action, target, which].filter(Boolean).join(" ");
}
