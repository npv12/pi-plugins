import {
  replaceControlCharacters,
  stripTerminalSequences,
} from "@earendil-works/pi-tui";
import { homedir } from "node:os";
import { isAbsolute, relative, sep } from "node:path";

export function duration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return "-";
  if (ms < 50) return "<0.1s";
  if (ms < 59_950) return `${(ms / 1000).toFixed(ms < 9_950 ? 1 : 0)}s`;
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}m ${seconds % 60}s`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function plural(count: number, noun: string, many = `${noun}s`): string {
  return `${count} ${count === 1 ? noun : many}`;
}

export function cleanLine(text: string): string {
  return replaceControlCharacters(stripTerminalSequences(text));
}

export function clean(text: string): string {
  return stripTerminalSequences(text)
    .replace(/\t/g, "   ")
    .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "");
}

export function shortPath(path: string, cwd?: string): string {
  if (cwd && isAbsolute(path)) {
    const inside = relative(cwd, path);
    if (inside === "") return ".";
    if (
      inside !== ".." &&
      !inside.startsWith(`..${sep}`) &&
      !isAbsolute(inside)
    ) {
      return inside;
    }
  }
  const home = homedir();
  return path === home || path.startsWith(home + sep)
    ? `~${path.slice(home.length)}`
    : path;
}

const isKnown = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/** "999", "31.2k", "1M". Unknown is never shown as zero. */
export function tokens(value: number | null | undefined): string {
  if (!isKnown(value)) return "-";
  if (value < 1_000) return String(Math.round(value));
  const [scaled, unit] =
    value < 999_500 ? [value / 1_000, "k"] : [value / 1_000_000, "M"];
  return `${scaled.toFixed(scaled >= 100 ? 0 : 1).replace(/\.0$/, "")}${unit}`;
}

export function percent(ratio: number | null | undefined, digits = 0): string {
  return isKnown(ratio) ? `${(ratio * 100).toFixed(digits)}%` : "-";
}

/** "5:45 PM", with the day when it was not today. */
export function clock(at: number, now = new Date()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  return date.toDateString() === now.toDateString()
    ? time
    : `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${time}`;
}

/** Time left: "44m", "2h 44m", "6.1d". Empty once it has passed. */
export function until(at: number | undefined, now = Date.now()): string {
  const minutes = at === undefined ? 0 : Math.ceil((at - now) / 60_000);
  if (minutes <= 0) return "";
  if (minutes < 60) return `${minutes}m`;
  return minutes < 24 * 60
    ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
    : `${(minutes / 60 / 24).toFixed(1)}d`;
}
