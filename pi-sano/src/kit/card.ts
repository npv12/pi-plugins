import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  truncateToWidth,
} from "@earendil-works/pi-tui";

import type { Hoverable } from "./element.ts";
import { MouseEventType, paintBg } from "./layout.ts";
import { Bg, Fg } from "./theme.ts";

const PADDING_X = 2;
const PADDING_Y = 1;
const GAP = 1;

export interface CardOptions {
  bordered: boolean;
  children: Array<Component & Hoverable>;
}

export const DEFAULT_CARD_OPTIONS = {
  bordered: false,
};

export class Card implements Component, Hoverable {
  private readonly getTheme: () => Theme;
  private readonly bordered: boolean;
  private children: Array<Component & Hoverable>;
  private heights: number[] = [];
  private innerWidth = 0;
  private hovered?: Component & Hoverable;

  constructor(getTheme: () => Theme, options: CardOptions) {
    this.getTheme = getTheme;
    this.bordered = options.bordered;
    this.children = [...options.children];
  }

  setChildren(children: Array<Component & Hoverable>): void {
    this.leave();
    this.children = [...children];
  }

  invalidate(): void {
    for (const child of this.children) child.invalidate();
  }

  leave(): void {
    this.hovered?.leave?.();
    this.hovered = undefined;
  }

  render(width: number): readonly string[] {
    if (width <= 0) {
      this.heights = [];
      this.innerWidth = 0;
      return [];
    }
    const theme = this.getTheme();
    const insetX = (this.bordered ? 1 : 0) + PADDING_X;
    const inner = Math.max(0, width - insetX * 2);
    this.innerWidth = inner;

    const content: string[] = [];
    const heights: number[] = [];
    this.children.forEach((child, index) => {
      if (index > 0) {
        for (let i = 0; i < GAP; i++) content.push("");
      }
      const lines = inner > 0 ? child.render(inner) : [];
      heights.push(lines.length);
      for (const line of lines)
        content.push(truncateToWidth(line, inner, "...", true));
    });
    this.heights = heights;

    const pad = " ".repeat(PADDING_X);
    const blank = Array.from({ length: PADDING_Y }, () => "");
    const body = [...blank, ...content, ...blank];

    if (!this.bordered) {
      return body.map((line) =>
        paintBg(
          theme,
          Bg.Panel,
          truncateToWidth(
            `${pad}${truncateToWidth(line, inner, "...", true)}${pad}`,
            width,
            "...",
            true
          )
        )
      );
    }

    const edge = (s: string) => theme.fg(Fg.Border, s);
    const across = "─".repeat(Math.max(0, width - 2));
    const framed = [
      edge(`╭${across}╮`),
      ...body.map(
        (line) =>
          `${edge("│")}${pad}${truncateToWidth(line, inner, "...", true)}${pad}${edge("│")}`
      ),
      edge(`╰${across}╯`),
    ];
    return framed.map((line) =>
      paintBg(theme, Bg.Panel, truncateToWidth(line, width, "...", true))
    );
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const hit = this.hitAt(event.x, event.y);
    if (event.type === MouseEventType.Move) {
      const changed = this.hovered !== hit?.component;
      if (changed) {
        this.hovered?.leave?.();
        this.hovered = hit?.component;
      }
      const result = hit
        ? hit.component.handleMouse?.({
            ...event,
            x: hit.localX,
            y: hit.localY,
            width: this.innerWidth,
            height: hit.height,
          })
        : undefined;
      return changed ? { handled: true, render: true, ...result } : result;
    }
    if (!hit) return undefined;
    return hit.component.handleMouse?.({
      ...event,
      x: hit.localX,
      y: hit.localY,
      width: this.innerWidth,
      height: hit.height,
    });
  }

  private hitAt(
    x: number,
    y: number
  ):
    | {
        component: Component & Hoverable;
        localX: number;
        localY: number;
        height: number;
      }
    | undefined {
    const insetX = (this.bordered ? 1 : 0) + PADDING_X;
    const localX = x - insetX;
    if (localX < 0 || localX >= this.innerWidth) return undefined;

    let top = (this.bordered ? 1 : 0) + PADDING_Y;
    for (let i = 0; i < this.children.length; i++) {
      const height = this.heights[i] ?? 0;
      if (y >= top && y < top + height) {
        return {
          component: this.children[i]!,
          localX,
          localY: y - top,
          height,
        };
      }
      top += height + GAP;
    }
    return undefined;
  }
}
