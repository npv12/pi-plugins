import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  type TuiMouseEvent,
  type TuiMouseEventResult,
  truncateToWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";

import type { Element, Stop } from "./element.ts";
import {
  MouseEventType,
  isLeftClick,
  isLeftPress,
  paintBg,
  spread,
} from "./layout.ts";
import { Bg, Fg } from "./theme.ts";

/** Lines that act as one. */
export interface Row {
  lines: readonly string[];
  /** Drawn instead while the mouse or the keyboard is on it. */
  activeLines?: readonly string[];
  onPress?: () => void;
  /** Where the keyboard starts. */
  preferred?: boolean;
}

/** A list made anew from data on every draw. Rows that can be pressed light up. */
export class Rows implements Element {
  private readonly getTheme: () => Theme;
  private readonly getRows: (width: number) => readonly Row[];
  private rows: readonly Row[] = [];
  private hovered = -1;
  private focused = -1;

  constructor(
    getTheme: () => Theme,
    getRows: (width: number) => readonly Row[]
  ) {
    this.getTheme = getTheme;
    this.getRows = getRows;
  }

  invalidate(): void {}

  leave(): boolean {
    const had = this.hovered >= 0;
    this.hovered = -1;
    return had;
  }

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    this.rows = this.getRows(width);
    return this.rows.flatMap((row, index) => {
      const active =
        row.onPress && (index === this.hovered || index === this.focused);
      if (!active) {
        return row.lines.map((line) => truncateToWidth(line, width, "..."));
      }
      return (row.activeLines ?? row.lines).map((line) =>
        paintBg(theme, Bg.Selected, truncateToWidth(line, width, "...", true))
      );
    });
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const index = this.indexAt(event.y);
    const press = this.rows[index]?.onPress;
    if (event.type === MouseEventType.Move) {
      const next = press ? index : -1;
      const render = next !== this.hovered;
      this.hovered = next;
      return press || render ? { handled: true, render } : undefined;
    }
    if (!press) return undefined;
    if (isLeftPress(event)) return { handled: true };
    if (!isLeftClick(event)) return undefined;
    press();
    return { handled: true, render: true };
  }

  stops(): Stop[] {
    let top = 0;
    return this.rows.flatMap(({ lines, onPress, preferred }, index) => {
      const start = top;
      top += lines.length;
      if (!onPress) return [];
      return [
        {
          top: start,
          height: lines.length,
          focused: this.focused === index,
          preferred,
          focus: (on: boolean) => {
            if (on) this.focused = index;
            else if (this.focused === index) this.focused = -1;
          },
          press: onPress,
        },
      ];
    });
  }

  private indexAt(y: number): number {
    let bottom = 0;
    return this.rows.findIndex(({ lines }) => y < (bottom += lines.length));
  }
}

/** Text that wraps, read again on every draw. */
export class Paragraph implements Element {
  private readonly getLines: (width: number) => readonly string[];

  constructor(getLines: (width: number) => readonly string[]) {
    this.getLines = getLines;
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    return this.getLines(width).flatMap((line) =>
      line ? wrapTextWithAnsi(line, width) : [""]
    );
  }
}

/** A name and its value at opposite ends. */
export const fact = (
  theme: Theme,
  width: number,
  name: string,
  value: string
): string => spread(theme.fg(Fg.Muted, name), theme.fg(Fg.Muted, value), width);
