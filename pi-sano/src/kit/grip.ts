import type { Theme } from "@earendil-works/pi-coding-agent";
import type {
  Component,
  TuiMouseEvent,
  TuiMouseEventResult,
} from "@earendil-works/pi-tui";

import { MouseEventType, isLeftPress, paintBg } from "./layout.ts";
import { Bg, Fg } from "./theme.ts";

export interface GripOptions {
  getHeight: () => number;
  /** Called with the screen column under the mouse while dragging. */
  onDrag: (column: number) => void;
}

/** A vertical line, one column wide, that can be dragged sideways. */
export class Grip implements Component {
  private readonly getTheme: () => Theme;
  private readonly options: GripOptions;
  private dragging = false;

  constructor(getTheme: () => Theme, options: GripOptions) {
    this.getTheme = getTheme;
    this.options = options;
  }

  invalidate(): void {}

  render(): readonly string[] {
    const theme = this.getTheme();
    const cell = paintBg(theme, Bg.Panel, theme.fg(Fg.BorderMuted, "│"));
    return new Array<string>(Math.max(0, this.options.getHeight())).fill(cell);
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (isLeftPress(event)) {
      this.dragging = true;
      return { capture: true };
    }
    if (!this.dragging) return undefined;
    if (event.type === MouseEventType.Drag) {
      this.options.onDrag(event.screenX);
      return { handled: true };
    }
    if (event.type === MouseEventType.Release) {
      this.dragging = false;
      return { handled: true };
    }
    return undefined;
  }
}
