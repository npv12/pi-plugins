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
  if (width <= 3) return truncateToWidth("...", width, "");
  const end = sliceByColumn(path, excess + 3, width - 3);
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

/** The part of a line around its first match. The words are in lower case. */
export function around(
  line: string,
  words: readonly string[],
  width: number
): string {
  const lower = line.toLowerCase();
  const found = words
    .map((word) => lower.indexOf(word))
    .filter((at) => at >= 0);
  if (!found.length) return truncateToWidth(line, width, "...");
  // Counted in columns, so that an emoji is never cut in half.
  const at = visibleWidth(line.slice(0, Math.min(...found)));
  const total = visibleWidth(line);
  const latest = total - width + 3;
  const start = Math.max(0, Math.min(at - Math.floor(width / 4), latest));
  const shown = start
    ? `...${sliceByColumn(line, start, total - start)}`
    : line;
  return truncateToWidth(shown, width, "...");
}
