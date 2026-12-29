import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import {
  type TuiMouseEvent,
  type TuiMouseEventResult,
  matchesKey,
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

export const ButtonTone = {
  Default: "default",
  Accent: "accent",
  Danger: "danger",
} as const;
export type ButtonTone = (typeof ButtonTone)[keyof typeof ButtonTone];

const TONE_COLOR: Record<ButtonTone, { idle: ThemeColor; active: ThemeColor }> =
  {
    [ButtonTone.Default]: { idle: Fg.Text, active: Fg.Accent },
    [ButtonTone.Accent]: { idle: Fg.Accent, active: Fg.Accent },
    [ButtonTone.Danger]: { idle: Fg.Error, active: Fg.Error },
  };

export interface ButtonOptions {
  label: Label;
  onPress: () => void;
  tone: ButtonTone;
  disabled: boolean;
}

export const DEFAULT_BUTTON_OPTIONS = {
  tone: ButtonTone.Default as ButtonTone,
  disabled: false,
};

export class Button implements Element {
  private readonly getTheme: () => Theme;
  private readonly onPress: () => void;
  private label: Label;
  private tone: ButtonTone;
  private disabled: boolean;
  private focused = false;
  private hovered = false;

  constructor(getTheme: () => Theme, options: ButtonOptions) {
    this.getTheme = getTheme;
    this.label = options.label;
    this.onPress = options.onPress;
    this.tone = options.tone;
    this.disabled = options.disabled;
  }

  get isDisabled(): boolean {
    return this.disabled;
  }

  setLabel(label: Label): void {
    this.label = label;
  }

  setDisabled(disabled: boolean): void {
    this.disabled = disabled;
    if (disabled) this.hovered = false;
  }

  setFocused(focused: boolean): void {
    this.focused = focused;
  }

  leave(): void {
    this.hovered = false;
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const text = center(labelOf(this.label), width);
    const active = !this.disabled && (this.focused || this.hovered);
    const fg = this.colorFor(active);
    const styled = active ? theme.bold(theme.fg(fg, text)) : theme.fg(fg, text);
    return [this.disabled ? styled : paintBg(theme, Bg.Selected, styled)];
  }

  handleInput(data: string): void {
    if (this.disabled) return;
    if (matchesKey(data, "enter") || matchesKey(data, "space")) {
      this.onPress();
    }
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (this.disabled) return undefined;
    if (event.type === MouseEventType.Move) {
      if (this.hovered) return { handled: true };
      this.hovered = true;
      return { handled: true, render: true };
    }
    if (isLeftPress(event)) return { handled: true };
    if (isLeftClick(event)) {
      this.onPress();
      return { handled: true, render: true };
    }
    return undefined;
  }

  stops(): Stop[] {
    if (this.disabled) return [];
    return [
      {
        top: 0,
        height: 1,
        focused: this.focused,
        focus: (on) => this.setFocused(on),
        press: this.onPress,
      },
    ];
  }

  private colorFor(active: boolean): ThemeColor {
    if (this.disabled) return Fg.Dim;
    return active ? TONE_COLOR[this.tone].active : TONE_COLOR[this.tone].idle;
  }
}
