/** Bars that say how much. */
import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";

import { mix, rgbOf } from "./shimmer.ts";
import { Fg } from "./theme.ts";

/** Where the gradient turns yellow. Past it, compaction is close. */
const WARM = 0.7;
const CELL = "▰";

/** Green, through yellow at 70%, to red. Without full color, the nearest of the three. */
export function heat(theme: Theme, at: number): (text: string) => string {
  const cool = at < WARM;
  const from = cool ? Fg.Success : Fg.Warning;
  const to = cool ? Fg.Warning : Fg.Error;
  const share = cool ? at / WARM : Math.min(1, (at - WARM) / (1 - WARM));
  const start = rgbOf(theme, from);
  const end = rgbOf(theme, to);
  if (start && end) return mix(start, end, share);
  return (text) => theme.fg(share < 0.5 ? from : to, text);
}

/** At least one cell for anything above nothing. */
const cellsFor = (ratio: number, width: number): number =>
  ratio > 0 ? Math.min(width, Math.max(1, Math.round(ratio * width))) : 0;

/** How full something is. Each cell has the color of its place on the bar. */
export function heatMeter(theme: Theme, ratio: number, width: number): string {
  const filled = cellsFor(ratio, width);
  const cells = Array.from({ length: filled }, (_, index) =>
    heat(theme, index / Math.max(1, width - 1))(CELL)
  );
  return cells.join("") + theme.fg(Fg.BorderMuted, CELL.repeat(width - filled));
}

/** What is left of a limit: plenty, running low, nearly out. */
export function leftColor(percent: number): ThemeColor {
  if (percent >= 50) return Fg.Success;
  return percent >= 20 ? Fg.Warning : Fg.Error;
}

/** How much is left, in the color of its state. */
export function leftMeter(
  theme: Theme,
  percent: number,
  width: number
): string {
  const filled = cellsFor(percent / 100, width);
  return (
    theme.fg(leftColor(percent), CELL.repeat(filled)) +
    theme.fg(Fg.BorderMuted, CELL.repeat(width - filled))
  );
}

/** One bar shared by several sizes. Each that is not zero gets a cell, as long as there are enough. */
export function stackedMeter(
  theme: Theme,
  parts: ReadonlyArray<{ size: number; color: ThemeColor }>,
  width: number
): string {
  const total = parts.reduce((sum, { size }) => sum + size, 0);
  if (!total) return theme.fg(Fg.BorderMuted, "━".repeat(width));
  const cells = parts.map(({ size }) => cellsFor(size / total, width));
  const largest = () => cells.indexOf(Math.max(...cells));
  let spare = width - cells.reduce((sum, count) => sum + count, 0);
  // More parts than cells, or rounding. The largest can miss a cell best.
  for (; spare < 0; spare++) cells[largest()]!--;
  cells[largest()]! += spare;
  return parts
    .map(({ color }, index) => theme.fg(color, "━".repeat(cells[index]!)))
    .join("");
}
