import type { Theme } from "@earendil-works/pi-coding-agent";
import type {
  TuiMouseEvent,
  TuiMouseEventResult,
} from "@earendil-works/pi-tui";

import { type Element, type Label, type Stop, labelOf } from "./element.ts";
import {
  MouseEventType,
  drawBox,
  isLeftClick,
  isLeftPress,
  spread,
} from "./layout.ts";
import { Fg } from "./theme.ts";

export interface FieldOptions {
  value: Label;
  onPress: () => void;
}

/** A value in a box with a `▾`, for something you choose from a list. */
export class Field implements Element {
  private readonly getTheme: () => Theme;
  private readonly options: FieldOptions;
  private hovered = false;
  private focused = false;

  constructor(getTheme: () => Theme, options: FieldOptions) {
    this.getTheme = getTheme;
    this.options = options;
  }

  invalidate(): void {}

  leave(): void {
    this.hovered = false;
  }

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const active = this.hovered || this.focused;
    const value = theme.fg(
      active ? Fg.Accent : Fg.Text,
      labelOf(this.options.value)
    );
    const arrow = theme.fg(active ? Fg.Accent : Fg.Muted, " ▾");
    return drawBox(theme, width, [
      spread(value, arrow, Math.max(0, width - 4)),
    ]);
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
        height: 3,
        focused: this.focused,
        focus: (on) => (this.focused = on),
        press: this.options.onPress,
      },
    ];
  }
}
