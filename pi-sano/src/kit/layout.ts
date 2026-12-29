import type { Theme, ThemeBg } from "@earendil-works/pi-coding-agent";
import {
  type TuiMouseButton,
  type TuiMouseEvent,
  type TuiMouseEventType,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

import { Fg } from "./theme.ts";

export const MouseEventType = {
  Press: "press",
  Release: "release",
  Move: "move",
  Drag: "drag",
  Click: "click",
  Wheel: "wheel",
} as const satisfies Record<string, TuiMouseEventType>;

export const MouseButton = {
  Left: "left",
  Middle: "middle",
  Right: "right",
  None: "none",
} as const satisfies Record<string, TuiMouseButton>;

export function center(text: string, width: number): string {
  const measured = visibleWidth(text);
  if (measured >= width) return truncateToWidth(text, width, "...", true);
  const left = Math.floor((width - measured) / 2);
  const right = width - measured - left;
  return `${" ".repeat(left)}${text}${" ".repeat(right)}`;
}

export function spread(left: string, right: string, width: number): string {
  const tail =
    visibleWidth(right) > width
      ? truncateToWidth(right, width, "...", true)
      : right;
  const room = Math.max(0, width - visibleWidth(tail));
  return truncateToWidth(left, room, "...", true) + tail;
}

export interface Cell {
  start: number;
  width: number;
}

/** Equal cells over the full width. */
export function cellsOf(count: number, width: number): Cell[] {
  const edge = (index: number) => Math.floor((width * index) / count);
  return Array.from({ length: count }, (_, index) => ({
    start: edge(index),
    width: edge(index + 1) - edge(index),
  }));
}

/** Pi's `theme.bg()` doesn't survive mid-line resets from truncation or nested backgrounds. */
export function paintBg(theme: Theme, bg: ThemeBg, text: string): string {
  const RESET_ALL = "\x1b[0m";
  const RESET_BG = "\x1b[49m";
  const open = theme.getBgAnsi(bg);
  if (!open) return text;
  return `${open}${text.replaceAll(RESET_ALL, `${RESET_ALL}${open}`).replaceAll(RESET_BG, open)}${RESET_BG}`;
}

export const isLeftClick = (event: TuiMouseEvent): boolean =>
  event.type === MouseEventType.Click && event.button === MouseButton.Left;

/** Take these, or Pi selects text on quick clicks and the later clicks are lost. */
export const isLeftPress = (event: TuiMouseEvent): boolean =>
  event.type === MouseEventType.Press && event.button === MouseButton.Left;

/** Rounded border frame around lines of width `width - 4`. Lines `below` go under a divider. */
export function drawBox(
  theme: Theme,
  width: number,
  lines: readonly string[],
  below: readonly string[] = []
): string[] {
  if (width < 4) {
    return [...lines, ...below].map((line) =>
      truncateToWidth(line, width, "...", true)
    );
  }
  const edge = (text: string) => theme.fg(Fg.Border, text);
  const across = "─".repeat(width - 2);
  const row = (line: string) =>
    `${edge("│")} ${truncateToWidth(line, width - 4, "...", true)} ${edge("│")}`;
  return [
    edge(`╭${across}╮`),
    ...lines.map(row),
    ...(below.length ? [edge(`├${across}┤`), ...below.map(row)] : []),
    edge(`╰${across}╯`),
  ];
}

/** For the few colors a theme has no name for, such as a brand's: "#89b4fa". */
export function paintHex(hex: string, text: string): string {
  const [red, green, blue] = [1, 3, 5].map((at) =>
    parseInt(hex.slice(at, at + 2), 16)
  );
  return `\x1b[38;2;${red};${green};${blue}m${text}\x1b[39m`;
}
