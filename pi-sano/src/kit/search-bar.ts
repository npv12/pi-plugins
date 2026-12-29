import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  Input,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  matchesKey,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

import type { Element } from "./element.ts";
import { drawBox, isLeftClick, isLeftPress } from "./layout.ts";
import { Fg } from "./theme.ts";

export interface SearchBarOptions {
  placeholder: string;
  /** Muted text on the right, such as how many were found. */
  getAside?: () => string;
  onChange?: () => void;
  /** It was clicked, so the owner should give it the keyboard. */
  onFocus?: () => void;
}

/** Keys for the text. Any other key is left to the owner while the bar is empty. */
const EDITING = ["left", "right", "home", "end"] as const;

/** A box to type a search in. */
export class SearchBar implements Element {
  /** Shows the cursor. */
  focused = false;
  private readonly getTheme: () => Theme;
  private readonly options: SearchBarOptions;
  private readonly input: Input;

  constructor(getTheme: () => Theme, options: SearchBarOptions) {
    this.getTheme = getTheme;
    this.options = options;
    this.input = new Input({
      prompt: "",
      placeholder: options.placeholder,
      placeholderStyle: (text) => getTheme().fg(Fg.Dim, text),
    });
  }

  get text(): string {
    return this.input.getValue();
  }

  /** What was typed, in lower case and split at spaces. */
  get words(): string[] {
    return this.text.toLowerCase().split(/\s+/).filter(Boolean);
  }

  clear(): void {
    this.input.setValue("");
    this.options.onChange?.();
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const aside = this.options.getAside?.() ?? "";
    const right = aside && ` ${aside}`;
    const room = Math.max(1, width - 4 - visibleWidth(right));
    this.input.focused = this.focused;
    // Pi's Input draws a cursor over the placeholder even without the keyboard.
    const typed =
      this.text || this.focused
        ? (this.input.render(room)[0] ?? "")
        : theme.fg(Fg.Dim, this.options.placeholder);
    return drawBox(theme, width, [
      truncateToWidth(typed, room, "", true) + theme.fg(Fg.Muted, right),
    ]);
  }

  /** True when the key was for the text. Escape empties it before it does anything else. */
  takes(data: string): boolean {
    const before = this.text;
    if (matchesKey(data, "escape")) {
      if (before) this.clear();
      return before !== "";
    }
    const editing = before && EDITING.some((key) => matchesKey(data, key));
    this.input.handleInput(data);
    if (this.text !== before) this.options.onChange?.();
    return editing || this.text !== before;
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (isLeftPress(event)) return { handled: true };
    if (!isLeftClick(event)) return undefined;
    this.options.onFocus?.();
    return { handled: true, render: true };
  }
}
