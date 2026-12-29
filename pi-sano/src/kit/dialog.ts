import type { Theme } from "@earendil-works/pi-coding-agent";
import { type TuiMouseEvent, matchesKey } from "@earendil-works/pi-tui";

import { Cursor, reveal } from "./cursor.ts";
import {
  type Element,
  type Label,
  type MouseResult,
  type Stop,
  labelOf,
  targetOf,
} from "./element.ts";
import { Header } from "./header.ts";
import { Hover } from "./hover.ts";
import { MouseEventType, drawBox, paintBg } from "./layout.ts";
import type { SearchBar } from "./search-bar.ts";
import { Stack } from "./stack.ts";
import { Bg, Fg } from "./theme.ts";

/** Border and one space, on each side. */
const INSET = 2;
/** The most of the screen's height it takes. */
const MAX_HEIGHT = 0.8;

export interface DialogOptions {
  title: Label;
  /** The keys that work here, shown at the bottom. */
  hints: Label;
  /** At the top. It gets what is typed. */
  search?: SearchBar;
  /** Stays above the children while they scroll. */
  pinned?: readonly Element[];
  /** Drawn top to bottom. They scroll when they do not fit. */
  children: readonly Element[];
  /** Rows on the screen. */
  getHeight: () => number;
  onClose: () => void;
  /** Gets every key first. True when it was used. */
  onKey?: (data: string) => boolean;
}

/** A box with a title, scrolling content and key hints. The arrow keys move between what can be pressed. */
export class Dialog implements Element {
  private readonly getTheme: () => Theme;
  private readonly options: DialogOptions;
  private readonly header: Header;
  private readonly pinned: Stack;
  private readonly content: Stack;
  private readonly hover = new Hover();
  private readonly cursor: Cursor;
  /** First content row shown, how many fit, and how many there are. */
  private top = 0;
  private rows = 0;
  private total = 0;
  /** Where the first content row is drawn. */
  private contentY = 0;

  constructor(getTheme: () => Theme, options: DialogOptions) {
    this.getTheme = getTheme;
    this.options = options;
    this.header = new Header(getTheme, {
      title: options.title,
      getAside: () => this.position(),
    });
    const { search, pinned = [], children } = options;
    this.pinned = new Stack(search ? [search, ...pinned] : pinned, { gap: 1 });
    this.content = new Stack(children);
    this.cursor = new Cursor(() => this.content.stops());
  }

  /** Pi sets this when the dialog gets the keyboard. */
  get focused(): boolean {
    return this.options.search?.focused ?? false;
  }

  set focused(on: boolean) {
    if (this.options.search) this.options.search.focused = on;
  }

  /** There is something for Enter to press. */
  get canPress(): boolean {
    return this.cursor.canPress;
  }

  invalidate(): void {
    this.pinned.invalidate();
    this.content.invalidate();
  }

  leave(): boolean {
    return this.hover.leave();
  }

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const inner = Math.max(1, width - INSET * 2);
    const pinned = this.pinned.render(inner);
    let landed: Stop | undefined;
    const content = this.cursor.draw(
      () => this.content.render(inner),
      (stop) => (landed = stop)
    );
    const above = pinned.length ? [...pinned, ""] : [];

    // Around the content: two borders, the title, the hints, and a blank line beside each.
    const around = above.length + 6;
    const most = Math.floor(this.options.getHeight() * MAX_HEIGHT) - around;
    this.total = content.length;
    this.rows = Math.max(1, Math.min(this.total, most));
    this.contentY = above.length + 3;
    this.scrollTo(landed ? reveal(landed, this.top, this.rows) : this.top);

    return drawBox(theme, width, [
      ...this.header.render(inner),
      "",
      ...above,
      ...content.slice(this.top, this.top + this.rows),
      "",
      theme.fg(Fg.Muted, labelOf(this.options.hints)),
    ]).map((line) => paintBg(theme, Bg.Panel, line));
  }

  /** Starts again at the top, for when the children show something else. */
  reset(): void {
    this.top = 0;
    this.cursor.reset();
  }

  handleInput(data: string): void {
    const { onKey, search, onClose } = this.options;
    if (onKey?.(data)) return;
    const before = search?.text;
    if (search?.takes(data)) {
      if (search.text !== before) this.reset();
    } else if (matchesKey(data, "escape")) onClose();
    else if (matchesKey(data, "enter")) this.cursor.press();
    else if (matchesKey(data, "up")) this.move(-1);
    else if (matchesKey(data, "down")) this.move(1);
    else if (matchesKey(data, "pageUp")) this.scrollBy(-this.rows);
    else if (matchesKey(data, "pageDown")) this.scrollBy(this.rows);
  }

  handleMouse(event: TuiMouseEvent): MouseResult {
    if (event.type === MouseEventType.Wheel) {
      // Always taken, or Pi would scroll the chat behind it.
      this.scrollBy(event.wheelDelta ?? 0);
      this.leave();
      return { handled: true, target: targetOf(this, event) };
    }
    return this.hover.follow(this, event, this.sendToChild(event));
  }

  private sendToChild(event: TuiMouseEvent): MouseResult {
    const x = event.x - INSET;
    const width = event.width - INSET * 2;
    if (x < 0 || x >= width) return undefined;
    const row = event.y - this.contentY;
    if (row >= this.rows) return undefined;
    if (row >= 0) {
      const y = this.top + row;
      return this.content.handleMouse({
        ...event,
        x,
        y,
        width,
        height: this.total,
      });
    }
    // Pinned children start below the border, the title and a blank line.
    const y = event.y - 3;
    const height = this.contentY - 3;
    return this.pinned.handleMouse({ ...event, x, y, width, height });
  }

  private move(by: 1 | -1): void {
    const stop = this.cursor.move(by);
    this.scrollTo(stop ? reveal(stop, this.top, this.rows) : this.top + by);
  }

  private scrollBy(rows: number): void {
    this.scrollTo(this.top + rows);
    this.cursor.stayWithin(this.top, this.rows);
  }

  private scrollTo(top: number): void {
    this.top = Math.max(0, Math.min(top, this.total - this.rows));
  }

  /** "11-20 of 45", or nothing when it all fits. */
  private position(): string {
    if (this.total <= this.rows) return "";
    return `${this.top + 1}-${this.top + this.rows} of ${this.total}`;
  }
}
