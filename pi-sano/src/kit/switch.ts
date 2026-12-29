import type { Theme } from "@earendil-works/pi-coding-agent";
import type {
  TuiMouseEvent,
  TuiMouseEventResult,
} from "@earendil-works/pi-tui";

import { type Element, type Label, type Stop, labelOf } from "./element.ts";
import {
  MouseEventType,
  cellsOf,
  center,
  isLeftClick,
  isLeftPress,
  paintBg,
} from "./layout.ts";
import { Bg, Fg } from "./theme.ts";

export interface SwitchOptions<Id extends string> {
  options: ReadonlyArray<{ id: Id; label: Label }>;
  getActive: () => Id;
  onSelect: (id: Id) => void;
}

/** Options side by side, one of them on. The keyboard steps to the next. */
export class Switch<Id extends string> implements Element {
  private readonly getTheme: () => Theme;
  private readonly settings: SwitchOptions<Id>;
  private hovered?: Id;
  private focused = false;

  constructor(getTheme: () => Theme, settings: SwitchOptions<Id>) {
    this.getTheme = getTheme;
    this.settings = settings;
  }

  invalidate(): void {}

  leave(): void {
    this.hovered = undefined;
  }

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const { options, getActive } = this.settings;
    const active = getActive();
    const cells = cellsOf(options.length, width);
    const drawn = options.map(({ id, label }, index) => {
      const text = center(labelOf(label), cells[index]!.width);
      if (id === active) {
        const on = theme.fg(Fg.Accent, text);
        const styled = this.focused ? theme.bold(theme.underline(on)) : on;
        return paintBg(theme, Bg.Selected, styled);
      }
      return theme.fg(id === this.hovered ? Fg.Accent : Fg.Muted, text);
    });
    return [drawn.join("")];
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const { options, onSelect } = this.settings;
    const index = cellsOf(options.length, event.width).findIndex(
      ({ start, width }) => event.x >= start && event.x < start + width
    );
    const id = options[index]?.id;
    if (id === undefined) return undefined;
    if (event.type === MouseEventType.Move) {
      const render = this.hovered !== id;
      this.hovered = id;
      return { handled: true, render };
    }
    if (isLeftPress(event)) return { handled: true };
    if (!isLeftClick(event)) return undefined;
    onSelect(id);
    return { handled: true, render: true };
  }

  /** Turns on the option after the active one. */
  next(): void {
    const { options, getActive, onSelect } = this.settings;
    const active = getActive();
    const at = options.findIndex(({ id }) => id === active);
    const next = options[(at + 1) % options.length];
    if (next) onSelect(next.id);
  }

  stops(): Stop[] {
    return [
      {
        top: 0,
        height: 1,
        focused: this.focused,
        focus: (on) => (this.focused = on),
        press: () => this.next(),
      },
    ];
  }
}
