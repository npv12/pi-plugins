import type { Theme } from "@earendil-works/pi-coding-agent";
import type {
  TuiMouseEvent,
  TuiMouseEventResult,
} from "@earendil-works/pi-tui";

import { type Element, type Label, type Stop, labelOf } from "./element.ts";
import {
  MouseEventType,
  center,
  isLeftClick,
  isLeftPress,
  paintBg,
} from "./layout.ts";
import { Bg, Fg } from "./theme.ts";

export interface ButtonOptions {
  label: Label;
  onPress: () => void;
  /** Red: it ends something. */
  danger?: boolean;
}

export class Button implements Element {
  private readonly getTheme: () => Theme;
  private readonly options: ButtonOptions;
  private focused = false;
  private hovered = false;

  constructor(getTheme: () => Theme, options: ButtonOptions) {
    this.getTheme = getTheme;
    this.options = options;
  }

  leave(): void {
    this.hovered = false;
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const { label, danger } = this.options;
    const active = this.focused || this.hovered;
    const color = danger ? Fg.Error : active ? Fg.Accent : Fg.Text;
    const text = theme.fg(color, center(labelOf(label), width));
    return [paintBg(theme, Bg.Selected, active ? theme.bold(text) : text)];
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type === MouseEventType.Move) {
      const render = !this.hovered;
      this.hovered = true;
      return { handled: true, render };
    }
    if (isLeftPress(event)) return { handled: true };
    if (!isLeftClick(event)) return undefined;
    this.options.onPress();
    return { handled: true, render: true };
  }

  stops(): Stop[] {
    return [
      {
        top: 0,
        height: 1,
        focused: this.focused,
        focus: (on) => (this.focused = on),
        press: this.options.onPress,
      },
    ];
  }
}
