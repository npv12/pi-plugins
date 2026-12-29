/** Shortening and marking text. */
import {
  sliceByColumn,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

/** Shortens a path from the start, at a folder when it can: the file name is the useful end. */
export function fitPath(path: string, width: number): string {
  const excess = visibleWidth(path) - width;
  if (excess <= 0) return path;
  const end = sliceByColumn(path, excess + 3, Math.max(0, width - 3));
  const folder = end.indexOf("/");
  return `...${folder > 0 ? end.slice(folder) : end}`;
}

/** Paints every occurrence of the words one way and the rest another. */
export function highlight(
  text: string,
  words: readonly string[],
  match: (text: string) => string,
  rest: (text: string) => string
): string {
  if (!words.length) return rest(text);
  const escaped = words.map((word) =>
    word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  );
  return text
    .split(new RegExp(`(${escaped.join("|")})`, "gi"))
    .map((part, index) => {
      if (!part) return "";
      return index % 2 ? match(part) : rest(part);
    })
    .join("");
}

/** The part of a line around its first match. */
export function around(
  line: string,
  words: readonly string[],
  width: number
): string {
  const lower = line.toLowerCase();
  const found = words
    .map((word) => lower.indexOf(word))
    .filter((at) => at >= 0);
  const at = Math.min(...found, line.length);
  const latest = line.length - width + 3;
  const start = Math.max(0, Math.min(at - Math.floor(width / 4), latest));
  const shown = start ? `...${line.slice(start)}` : line;
  return truncateToWidth(shown, width, "...");
}
