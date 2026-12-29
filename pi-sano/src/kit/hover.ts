import type { Component, TuiMouseEvent } from "@earendil-works/pi-tui";

import { type Hoverable, type MouseResult, targetOf } from "./element.ts";
import { MouseEventType } from "./layout.ts";

/** Remembers which child the mouse is over: Pi says where the mouse is, not what it left. */
export class Hover {
  private over?: Component & Hoverable;

  /** True when something was hovered, so it has to be drawn again. */
  leave(): boolean {
    const had = this.over !== undefined;
    this.over?.leave?.();
    this.over = undefined;
    return had;
  }

  /** Takes what the children of `owner` answered, and asks for a redraw if the mouse changed child. */
  follow(
    owner: Component,
    event: TuiMouseEvent,
    result: MouseResult
  ): MouseResult {
    const next = result?.target.component;
    if (event.type !== MouseEventType.Move || next === this.over) return result;
    this.leave();
    this.over = next;
    const target = result?.target ?? targetOf(owner, event);
    return { ...result, target, handled: true, render: true };
  }
}
