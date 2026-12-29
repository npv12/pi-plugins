import { type TuiMouseEvent, truncateToWidth } from "@earendil-works/pi-tui";

import {
  type Element,
  type MouseResult,
  type Stop,
  sendTo,
} from "./element.ts";

const GAP = 1;

export interface Column {
  child: Element;
  /** Columns without one share what is left. */
  width?: number;
  isVisible?: () => boolean;
}

interface Placed {
  child: Element;
  lines: readonly string[];
  x: number;
  width: number;
  top: number;
}

/** Children side by side. A lower one is centered against the highest. */
export class Columns implements Element {
  private readonly columns: readonly Column[];
  private placed: Placed[] = [];

  constructor(columns: readonly Column[]) {
    this.columns = columns;
  }

  invalidate(): void {
    for (const { child } of this.columns) child.invalidate();
  }

  leave(): boolean {
    let changed = false;
    for (const { child } of this.columns) {
      changed = child.leave?.() === true || changed;
    }
    return changed;
  }

  render(width: number): readonly string[] {
    const shown = this.columns.filter(({ isVisible }) => isVisible?.() ?? true);
    const sharing = shown.filter((column) => column.width === undefined).length;
    const taken = shown.reduce((sum, column) => sum + (column.width ?? 0), 0);
    let spare = Math.max(0, width - taken - GAP * (shown.length - 1));
    let left = sharing;
    let x = 0;
    this.placed = shown.map((column) => {
      const own = column.width ?? Math.floor(spare / left);
      if (column.width === undefined) {
        spare -= own;
        left--;
      }
      const lines = column.child.render(Math.max(1, own));
      const placed = { child: column.child, lines, x, width: own, top: 0 };
      x += own + GAP;
      return placed;
    });
    const height = Math.max(0, ...this.placed.map(({ lines }) => lines.length));
    for (const each of this.placed) {
      each.top = Math.floor((height - each.lines.length) / 2);
    }
    return Array.from({ length: height }, (_, row) => {
      const cells = this.placed.map((each) =>
        truncateToWidth(each.lines[row - each.top] ?? "", each.width, "", true)
      );
      return truncateToWidth(cells.join(" ".repeat(GAP)), width, "");
    });
  }

  handleMouse(event: TuiMouseEvent): MouseResult {
    const hit = this.placed.find(
      ({ x, width, top, lines }) =>
        event.x >= x &&
        event.x < x + width &&
        event.y >= top &&
        event.y < top + lines.length
    );
    return (
      hit &&
      sendTo(hit.child, {
        ...event,
        x: event.x - hit.x,
        y: event.y - hit.top,
        width: hit.width,
        height: hit.lines.length,
      })
    );
  }

  stops(): Stop[] {
    return this.placed.flatMap(({ child, top }) =>
      (child.stops?.() ?? []).map((stop) => ({ ...stop, top: top + stop.top }))
    );
  }
}
