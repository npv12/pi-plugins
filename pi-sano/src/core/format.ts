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
