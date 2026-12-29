import { type TuiMouseEvent, truncateToWidth } from "@earendil-works/pi-tui";

import {
  type Element,
  type MouseResult,
  type Stop,
  sendTo,
} from "./element.ts";

export interface StackOptions {
  /** Blank lines between children. */
  gap?: number;
  /** Columns the children are moved to the right. */
  indent?: number;
  isVisible?: () => boolean;
}

interface Placed {
  child: Element;
  top: number;
  height: number;
}

/** Children from top to bottom. One that draws nothing takes no space, not even a gap. */
export class Stack implements Element {
  private readonly children: readonly Element[];
  private readonly gap: number;
  private readonly indent: number;
  private readonly isVisible: () => boolean;
  private placed: Placed[] = [];

  constructor(children: readonly Element[], options: StackOptions = {}) {
    this.children = children;
    this.gap = options.gap ?? 0;
    this.indent = options.indent ?? 0;
    this.isVisible = options.isVisible ?? (() => true);
  }

  invalidate(): void {
    for (const child of this.children) child.invalidate();
  }

  leave(): boolean {
    let changed = false;
    for (const child of this.children) {
      changed = child.leave?.() === true || changed;
    }
    return changed;
  }

  render(width: number): readonly string[] {
    this.placed = [];
    if (!this.isVisible()) return [];
    const margin = " ".repeat(this.indent);
    const lines: string[] = [];
    for (const child of this.children) {
      const drawn = child.render(Math.max(1, width - this.indent));
      if (!drawn.length) continue;
      if (lines.length) lines.push(...new Array<string>(this.gap).fill(""));
      this.placed.push({ child, top: lines.length, height: drawn.length });
      for (const line of drawn) {
        lines.push(margin ? truncateToWidth(margin + line, width, "") : line);
      }
    }
    return lines;
  }

  handleMouse(event: TuiMouseEvent): MouseResult {
    const x = event.x - this.indent;
    const hit = this.placed.find(
      ({ top, height }) => event.y >= top && event.y < top + height
    );
    if (!hit || x < 0) return undefined;
    return sendTo(hit.child, {
      ...event,
      x,
      y: event.y - hit.top,
      width: event.width - this.indent,
      height: hit.height,
    });
  }

  stops(): Stop[] {
    return this.placed.flatMap(({ child, top }) =>
      (child.stops?.() ?? []).map((stop) => ({ ...stop, top: top + stop.top }))
    );
  }
}
