import type { Stop } from "./element.ts";

/** Where the keyboard is among the stops of some content. The stops themselves remember being focused. */
export class Cursor {
  private readonly getStops: () => Stop[];
  private readonly isOn: () => boolean;
  /** Used again when the focused stop has disappeared. */
  private last: number | undefined;
  /** Kept because it may be hidden by the time the cursor moves on, and must not come back focused. */
  private landed: Stop | undefined;

  constructor(getStops: () => Stop[], isOn: () => boolean = () => true) {
    this.getStops = getStops;
    this.isOn = isOn;
  }

  get canPress(): boolean {
    return this.getStops().length > 0;
  }

  /** Back to where it starts, once the content is drawn again. */
  reset(): void {
    this.landed?.focus(false);
    this.landed = undefined;
    this.last = undefined;
  }

  /** Draws the content, and again when the cursor had to be put somewhere first. */
  draw<Lines>(render: () => Lines, onLand: (stop: Stop) => void): Lines {
    if (!this.isOn()) this.reset();
    const lines = render();
    if (!this.isOn() || this.focused) return lines;
    const stops = this.getStops();
    if (!stops.length) return lines;
    const preferred = Math.max(
      0,
      stops.findIndex((stop) => stop.preferred)
    );
    const index = Math.min(this.last ?? preferred, stops.length - 1);
    const stop = this.land(stops, index);
    onLand(stop);
    return render();
  }

  /** The stop it moved to, or undefined when there is none that way. */
  move(by: 1 | -1): Stop | undefined {
    const stops = this.getStops();
    const at = stops.findIndex(({ focused }) => focused);
    const next = at < 0 ? 0 : at + by;
    return stops[next] && this.land(stops, next);
  }

  press(): void {
    this.focused?.press();
  }

  /** After scrolling, moves to the nearest stop that is still on screen. */
  stayWithin(top: number, height: number): void {
    const { focused } = this;
    if (!focused) return;
    const isShown = (stop: Stop) =>
      stop.top >= top && stop.top + stop.height <= top + height;
    if (isShown(focused)) return;
    const stops = this.getStops();
    const next =
      focused.top < top
        ? stops.findIndex(isShown)
        : stops.findLastIndex(isShown);
    if (next >= 0) this.land(stops, next);
  }

  private get focused(): Stop | undefined {
    return this.getStops().find(({ focused }) => focused);
  }

  private land(stops: Stop[], index: number): Stop {
    this.landed?.focus(false);
    const stop = stops[index]!;
    this.landed = stop;
    stop.focus(true);
    this.last = index;
    return stop;
  }
}

/** The first row to show so that a stop is on screen. */
export function reveal(stop: Stop, top: number, height: number): number {
  if (stop.top < top) return stop.top;
  return Math.max(top, stop.top + stop.height - height);
}
