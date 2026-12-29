import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  type TuiMouseEvent,
  type TuiMouseEventResult,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

import { type Element, type Label, type Stop, labelOf } from "./element.ts";
import { MouseEventType, isLeftClick, isLeftPress, spread } from "./layout.ts";
import { FRAME, shimmer } from "./shimmer.ts";
import { Fg } from "./theme.ts";

const ARROW = " ›";
/** Easier to hit than the arrow alone. */
const ARROW_ZONE = 4;

export interface HeaderOptions {
  title: Label;
  /** Muted text on the right, read on every draw. */
  getAside?: () => string;
  /** Clicking the title. */
  onPress?: () => void;
  /** Clicking the `›` on the right, or anywhere when the title does nothing. */
  onOpen?: () => void;
  /** Hides the `›` while there is nothing to open. */
  canOpen?: () => boolean;
  /** The title shimmers while this is true. `redraw` asks for the next frame. */
  busy?: { isBusy: () => boolean; redraw: () => void };
}

type Part = "title" | "arrow";

export class Header implements Element {
  private readonly getTheme: () => Theme;
  private readonly options: HeaderOptions;
  private hovered?: Part;
  private focused = false;
  private frame?: ReturnType<typeof setTimeout>;

  constructor(getTheme: () => Theme, options: HeaderOptions) {
    this.getTheme = getTheme;
    this.options = options;
  }

  leave(): void {
    this.hovered = undefined;
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const { title, getAside, onPress } = this.options;
    const name = labelOf(title);
    const arrow = this.opens
      ? theme.fg(this.hovered === "arrow" ? Fg.Accent : Fg.Muted, ARROW)
      : "";
    // The title stays whole; the text beside it is cut first.
    const room = width - visibleWidth(name) - visibleWidth(arrow) - 2;
    const aside = truncateToWidth(getAside?.() ?? "", Math.max(0, room), "...");
    const lit =
      this.focused || (onPress !== undefined && this.hovered === "title");
    const drawn = this.isBusy()
      ? shimmer(theme, Fg.Text, name)
      : theme.fg(lit ? Fg.Accent : Fg.Text, name);
    return [
      spread(theme.bold(drawn), theme.fg(Fg.Muted, aside) + arrow, width),
    ];
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const part = this.partAt(event);
    if (!part) return undefined;
    if (event.type === MouseEventType.Move) {
      const render = this.hovered !== part;
      this.hovered = part;
      return { handled: true, render };
    }
    if (isLeftPress(event)) return { handled: true };
    if (!isLeftClick(event)) return undefined;
    if (part === "arrow") this.options.onOpen?.();
    else this.options.onPress?.();
    return { handled: true, render: true };
  }

  stops(): Stop[] {
    const press = this.options.onPress ?? (this.opens && this.options.onOpen);
    if (!press) return [];
    return [
      {
        top: 0,
        height: 1,
        focused: this.focused,
        focus: (on) => (this.focused = on),
        press,
      },
    ];
  }

  private get opens(): boolean {
    return (
      this.options.onOpen !== undefined && (this.options.canOpen?.() ?? true)
    );
  }

  private partAt({ x, width }: TuiMouseEvent): Part | undefined {
    const { onPress } = this.options;
    if (this.opens && (!onPress || x >= width - ARROW_ZONE)) return "arrow";
    return onPress ? "title" : undefined;
  }

  /** Each busy frame asks for the next, so it stops by itself when nothing draws it. */
  private isBusy(): boolean {
    const { busy } = this.options;
    if (!busy?.isBusy()) return false;
    this.frame ??= setTimeout(() => {
      this.frame = undefined;
      busy.redraw();
    }, FRAME);
    this.frame.unref();
    return true;
  }
}
