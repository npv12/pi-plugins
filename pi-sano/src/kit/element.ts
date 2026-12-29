/** What everything in the kit is made of: a Pi component that may also know about hover and the keyboard. */
import type {
  Component,
  Container,
  TuiMouseEvent,
} from "@earendil-works/pi-tui";

export interface Hoverable {
  /** The mouse is no longer over it. May say whether anything has to be drawn again. */
  leave?(): boolean | void;
}

export interface Element extends Component, Hoverable {
  /** What the keyboard can land on, top to bottom, placed by the last render. */
  stops?(): Stop[];
}

export interface Stop {
  top: number;
  height: number;
  focused: boolean;
  /** Where the keyboard starts, instead of at the first stop. */
  preferred?: boolean;
  focus(on: boolean): void;
  press(): void;
}

/** Text that is fixed, or read again on every draw. */
export type Label = string | (() => string);

export const labelOf = (label: Label): string =>
  typeof label === "string" ? label : label();

export type MouseResult = ReturnType<Container["handleMouse"]>;

/** Tells Pi which component took the event, and where that is on screen. */
export function targetOf(component: Component, event: TuiMouseEvent) {
  return {
    component,
    originX: event.screenX - event.x,
    originY: event.screenY - event.y,
    width: event.width,
    height: event.height,
  };
}

/** Hands an event to a child, in the child's own coordinates. */
export function sendTo(child: Component, event: TuiMouseEvent): MouseResult {
  const result = child.handleMouse?.(event);
  if (!result) return undefined;
  if ("target" in result) return result as MouseResult;
  if (!result.handled && !result.capture && !result.focus) return undefined;
  return { ...result, handled: true, target: targetOf(child, event) };
}
