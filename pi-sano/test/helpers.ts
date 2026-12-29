import type {
  Theme,
  ThemeBg,
  ThemeColor,
} from "@earendil-works/pi-coding-agent";
import type { Component, TuiMouseEvent } from "@earendil-works/pi-tui";
import { stripTerminalSequences } from "@earendil-works/pi-tui";

/** Minimal Theme stub emitting real ANSI codes so width & background restoration are truly tested. */
export function fakeTheme(): Theme {
  const fgCodes: Record<string, string> = {
    text: "\x1b[38;2;205;214;244m",
    muted: "\x1b[38;2;166;173;200m",
    dim: "\x1b[38;2;147;153;178m",
    accent: "\x1b[38;2;166;227;161m",
    error: "\x1b[38;2;243;139;168m",
    border: "\x1b[38;2;69;71;90m",
    borderMuted: "\x1b[38;2;52;53;72m",
  };
  const bgCodes: Record<string, string> = {
    customMessageBg: "\x1b[48;2;24;24;37m",
    selectedBg: "\x1b[48;2;49;50;68m",
  };
  return {
    fg: (color: ThemeColor, text: string) =>
      `${fgCodes[color] ?? "\x1b[37m"}${text}\x1b[39m`,
    bg: (color: ThemeBg, text: string) =>
      `${bgCodes[color] ?? "\x1b[40m"}${text}\x1b[49m`,
    getFgAnsi: (color: ThemeColor) => fgCodes[color] ?? "",
    getBgAnsi: (color: ThemeBg) => bgCodes[color] ?? "",
    underline: (text: string) => `\x1b[4m${text}\x1b[24m`,
    bold: (text: string) => `\x1b[1m${text}\x1b[22m`,
  } as unknown as Theme;
}

export function mouse(overrides: Partial<TuiMouseEvent>): TuiMouseEvent {
  return {
    type: "click",
    button: "left",
    x: 0,
    y: 0,
    screenX: 0,
    screenY: 0,
    width: 40,
    height: 10,
    shift: false,
    alt: false,
    ctrl: false,
    ...overrides,
  };
}

/** What a component shows, without colors. */
export const plain = (component: Component, width: number): string[] =>
  component.render(width).map(stripTerminalSequences);
