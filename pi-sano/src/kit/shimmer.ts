import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";

import { Fg } from "./theme.ts";

type Rgb = readonly [number, number, number];

/** How long one frame of `shimmer` lasts, in ms. */
export const FRAME = 90;
/** How far its light reaches to each side. */
const REACH = 3;

/** Light that sweeps over a text while something is on its way. Plain text without full color. */
export function shimmer(
  theme: Theme,
  color: ThemeColor,
  text: string,
  now = Date.now()
): string {
  const dim = rgbOf(theme, Fg.Border);
  const lit = rgbOf(theme, color);
  if (!dim || !lit) return theme.fg(color, text);
  const frame = Math.floor(now / FRAME) % (text.length + REACH * 2);
  const light = frame - REACH;
  return [...text]
    .map((letter, index) => {
      const share = Math.max(0, 1 - Math.abs(index - light) / REACH);
      return mix(dim, lit, share)(letter);
    })
    .join("");
}

/** A color between two others: 0 is the first, 1 the second. */
export function mix(from: Rgb, to: Rgb, share: number) {
  const channels = from.map((channel, index) =>
    Math.round(channel + (to[index]! - channel) * share)
  );
  return (text: string) => `\x1b[38;2;${channels.join(";")}m${text}\x1b[39m`;
}

/** Undefined when the terminal has no full color. */
export function rgbOf(theme: Theme, color: ThemeColor): Rgb | undefined {
  const found = /38;2;(\d+);(\d+);(\d+)/.exec(theme.getFgAnsi(color));
  return found
    ? [Number(found[1]), Number(found[2]), Number(found[3])]
    : undefined;
}
