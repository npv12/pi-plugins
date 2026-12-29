import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import {
  Box,
  type Component,
  ScrollView,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  VStack,
  matchesKey,
  truncateToWidth,
} from "@earendil-works/pi-tui";

import { Cursor, reveal } from "./cursor.ts";
import { type Element, targetOf } from "./element.ts";
import { Hover } from "./hover.ts";
import {
  type Cell,
  MouseEventType,
  cellsOf,
  center,
  isLeftClick,
  isLeftPress,
  paintBg,
} from "./layout.ts";
import type { SearchBar } from "./search-bar.ts";
import { Stack } from "./stack.ts";
import { Bg, Fg } from "./theme.ts";

const PADDING_X = 2;
/** Blank, titles, underline, blank. */
const STRIP_ROWS = 4;

export interface Tab<Id extends string = string> {
  id: Id;
  title: string;
  /** Drawn top to bottom with a blank line between them. */
  children: readonly Element[];
  /** One of the children. It gets what is typed while this tab has the keyboard. */
  search?: SearchBar;
}

export interface TabGroupOptions<Id extends string> {
  tabs: readonly Tab<Id>[];
  /** The owner keeps the active tab, so it can save it. */
  getActive: () => Id;
  onSelect: (id: Id) => void;
  /** Escape: the keyboard should go back to where it came from. */
  onExit?: () => void;
  /** Ctrl+C while the sidebar has focus. */
  onQuit?: () => void;
  /** Rows for the whole group, so the background reaches the bottom. */
  getHeight: () => number;
}

/** The first tab when the owner's choice is not one of them. */
function activeTab<Id extends string>({
  tabs,
  getActive,
}: TabGroupOptions<Id>): Tab<Id> | undefined {
  const active = getActive();
  return tabs.find(({ id }) => id === active) ?? tabs[0];
}

/** A row of titles above the children of the active tab. Each tab keeps its own scroll position. */
export class TabGroup<Id extends string> extends VStack implements Element {
  /** Pi sets this when the group gets or loses the keyboard. */
  focused = false;
  /** Page keys scroll this instead of the chat while it has the keyboard. */
  readonly capturesViewportInput = true;
  private readonly options: TabGroupOptions<Id>;
  private readonly pages = new Map<Id, Page>();

  constructor(getTheme: () => Theme, options: TabGroupOptions<Id>) {
    super();
    this.options = options;
    const strip = new TabStrip(getTheme, options, () => this.leave());
    this.addChild(strip, { basis: STRIP_ROWS, shrink: 0 });

    const onPanel = (color: ThemeColor) => (text: string) =>
      paintBg(getTheme(), Bg.Panel, getTheme().fg(color, text));
    for (const tab of options.tabs) {
      const { id } = tab;
      const pane: Pane = new Pane(getTheme, tab, {
        getHeight: () => Math.max(0, options.getHeight() - STRIP_ROWS),
        hasKeyboard: () => this.focused && activeTab(options)?.id === id,
        // The page may be scrolled past where the cursor starts.
        onLand: () =>
          pane.cursor.stayWithin(scroll.scrollTop, scroll.viewportHeight),
      });
      const scroll: ScrollView = new ScrollView(pane, {
        scrollbar: "auto",
        scrollbarTrackStyle: onPanel(Fg.ScrollbarTrack),
        scrollbarThumbStyle: onPanel(Fg.ScrollbarThumb),
      });
      this.pages.set(id, { pane, scroll });
      this.addChild(scroll, {
        basis: 0,
        grow: 1,
        visible: () => activeTab(options)?.id === id,
      });
    }
  }

  /** True when something was hovered, so it has to be drawn again. */
  leave(): boolean {
    let changed = false;
    for (const { pane } of this.pages.values()) {
      changed = pane.leave() || changed;
    }
    return changed;
  }

  /** Pi gives the mouse to the strip and the page first, so only the wheel is left for here. */
  override handleMouse(
    event: TuiMouseEvent
  ): ReturnType<VStack["handleMouse"]> {
    if (event.type !== MouseEventType.Wheel) return undefined;
    // Left to Pi, the wheel would also scroll the chat once this page is at its end.
    this.scrollBy(event.wheelDelta ?? 0);
    this.leave();
    return { handled: true, target: targetOf(this, event) };
  }

  handleInput(data: string): void {
    const page = this.activePage;
    if (!page) return;
    const { pane, scroll } = page;
    const pressed = (...keys: Parameters<typeof matchesKey>[1][]) =>
      keys.some((key) => matchesKey(data, key));

    const search = activeTab(this.options)?.search;
    const before = search?.text;
    if (search?.takes(data)) {
      if (search.text === before) return;
      scroll.scrollTo(0);
      pane.cursor.reset();
    } else if (pressed("ctrl+c")) this.options.onQuit?.();
    else if (pressed("escape")) this.options.onExit?.();
    else if (pressed("enter")) pane.cursor.press();
    else if (pressed("up")) this.move(-1);
    else if (pressed("down")) this.move(1);
    else if (pressed("left", "shift+tab")) this.step(-1);
    else if (pressed("right", "tab")) this.step(1);
    else if (pressed("pageUp")) this.scrollBy(-scroll.viewportHeight);
    else if (pressed("pageDown")) this.scrollBy(scroll.viewportHeight);
  }

  private get activePage(): Page | undefined {
    const tab = activeTab(this.options);
    return tab && this.pages.get(tab.id);
  }

  private move(by: 1 | -1): void {
    const page = this.activePage;
    if (!page) return;
    const { pane, scroll } = page;
    const stop = pane.cursor.move(by);
    if (!stop) scroll.scrollBy(by);
    else scroll.scrollTo(reveal(stop, scroll.scrollTop, scroll.viewportHeight));
  }

  private scrollBy(rows: number): void {
    const page = this.activePage;
    if (!page) return;
    const { pane, scroll } = page;
    scroll.scrollBy(rows);
    pane.cursor.stayWithin(scroll.scrollTop, scroll.viewportHeight);
  }

  private step(by: 1 | -1): void {
    const { tabs, onSelect } = this.options;
    const active = tabs.findIndex((tab) => tab === activeTab(this.options));
    const next = tabs[(active + by + tabs.length) % tabs.length];
    if (!next) return;
    this.leave();
    onSelect(next.id);
  }
}

interface Page {
  pane: Pane;
  scroll: ScrollView;
}

interface PaneOptions {
  getHeight: () => number;
  hasKeyboard: () => boolean;
  /** The cursor was put somewhere because it was nowhere. */
  onLand: () => void;
}

/** The children of one tab, on a background that fills the space below them. */
class Pane extends Box implements Element {
  readonly cursor: Cursor;
  private readonly search: SearchBar | undefined;
  private readonly blank: (width: number) => string;
  private readonly options: PaneOptions;
  private readonly hover = new Hover();

  constructor(getTheme: () => Theme, tab: Tab, options: PaneOptions) {
    const paint = (text: string) => paintBg(getTheme(), Bg.Panel, text);
    super(PADDING_X, 0, paint);
    this.blank = (width) => paint(" ".repeat(width));
    this.search = tab.search;
    this.options = options;
    const stack = new Stack(tab.children, { gap: 1 });
    this.addChild(stack);
    this.cursor = new Cursor(() => stack.stops(), options.hasKeyboard);
  }

  leave(): boolean {
    return this.hover.leave();
  }

  override render(width: number): string[] {
    if (this.search) this.search.focused = this.options.hasKeyboard();
    const lines = this.cursor.draw(
      () => super.render(width),
      this.options.onLand
    );
    const missing = Math.max(0, this.options.getHeight() - lines.length);
    return [...lines, ...new Array<string>(missing).fill(this.blank(width))];
  }

  override handleMouse(event: TuiMouseEvent): ReturnType<Box["handleMouse"]> {
    return this.hover.follow(this, event, super.handleMouse(event));
  }
}

class TabStrip<Id extends string> implements Component {
  private readonly getTheme: () => Theme;
  private readonly options: TabGroupOptions<Id>;

  /** Clears the hover below, and says whether there was any. */
  private readonly clearHover: () => boolean;

  constructor(
    getTheme: () => Theme,
    options: TabGroupOptions<Id>,
    clearHover: () => boolean
  ) {
    this.getTheme = getTheme;
    this.options = options;
    this.clearHover = clearHover;
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const { tabs } = this.options;
    const active = activeTab(this.options)?.id;
    const segments = this.segments(width);

    const row = (draw: (tab: Tab<Id>, width: number) => string): string => {
      let line = " ".repeat(PADDING_X);
      let end = 0;
      segments.forEach((segment, index) => {
        line += " ".repeat(segment.start - end);
        line += draw(tabs[index]!, segment.width);
        end = segment.start + segment.width;
      });
      return paintBg(theme, Bg.Panel, truncateToWidth(line, width, "", true));
    };

    const blank = row((_tab, size) => " ".repeat(size));
    return [
      blank,
      row(({ id, title }, size) =>
        theme.fg(id === active ? Fg.Text : Fg.Muted, center(title, size))
      ),
      row(({ id }, size) =>
        id === active ? theme.fg(Fg.Accent, "━".repeat(size)) : " ".repeat(size)
      ),
      blank,
    ];
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type === MouseEventType.Move) {
      return { handled: true, render: this.clearHover() };
    }
    if (isLeftPress(event)) return { handled: true };
    if (!isLeftClick(event)) return undefined;
    const column = event.x - PADDING_X;
    const index = this.segments(event.width).findIndex(
      ({ start, width }) => column >= start && column < start + width
    );
    const tab = this.options.tabs[index];
    if (tab) this.options.onSelect(tab.id);
    return { handled: true };
  }

  private segments(width: number): Cell[] {
    const room = Math.max(0, width - PADDING_X * 2);
    return cellsOf(this.options.tabs.length, room);
  }
}
