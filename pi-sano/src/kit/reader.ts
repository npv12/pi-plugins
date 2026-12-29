import type { Theme } from "@earendil-works/pi-coding-agent";
import { type TuiMouseEvent, matchesKey } from "@earendil-works/pi-tui";

import { Dialog } from "./dialog.ts";
import type { Element, MouseResult } from "./element.ts";

export interface Page {
  title: string;
  children: readonly Element[];
}

/** Opens a page on top of the one shown. Escape comes back. */
export type OpenPage = (page: Page) => void;

export interface ReaderOptions {
  /** The first page. */
  page: (open: OpenPage) => Page;
  getHeight: () => number;
  onClose: () => void;
}

/** Pages to read, each a dialog that keeps its place while others are on top. */
export class Reader implements Element {
  private readonly getTheme: () => Theme;
  private readonly options: ReaderOptions;
  private readonly dialogs: Dialog[] = [];

  constructor(getTheme: () => Theme, options: ReaderOptions) {
    this.getTheme = getTheme;
    this.options = options;
    this.open(options.page((page) => this.open(page)));
  }

  invalidate(): void {
    for (const dialog of this.dialogs) dialog.invalidate();
  }

  leave(): boolean {
    return this.shown.leave();
  }

  render(width: number): readonly string[] {
    return this.shown.render(width);
  }

  handleInput(data: string): void {
    if (matchesKey(data, "left") && this.dialogs.length > 1) this.back();
    else this.shown.handleInput(data);
  }

  handleMouse(event: TuiMouseEvent): MouseResult {
    return this.shown.handleMouse(event);
  }

  private get shown(): Dialog {
    return this.dialogs.at(-1)!;
  }

  private open({ title, children }: Page): void {
    const isFirst = this.dialogs.length === 0;
    const dialog: Dialog = new Dialog(this.getTheme, {
      title,
      hints: () => {
        const move = dialog.canPress ? "↑↓ move   enter open" : "↑↓ scroll";
        return `${move}   esc ${isFirst ? "close" : "back"}`;
      },
      children,
      getHeight: this.options.getHeight,
      onClose: () => this.back(),
    });
    this.dialogs.push(dialog);
  }

  private back(): void {
    if (this.dialogs.length === 1) this.options.onClose();
    else this.dialogs.pop();
  }
}
