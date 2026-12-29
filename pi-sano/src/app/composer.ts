/** Pi's text box in a rounded frame. While Pi works, a spinner takes the place of the `›`. */
import {
  CustomEditor,
  type KeybindingsManager,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  type EditorTheme,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  matchesKey,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

import { Fg } from "../kit/index.ts";

/** Margin, border and space on each side. The footer lines up with it. */
export const COMPOSER_SIDE = 3;

/** The `›` and a space. */
const SIGN = 2;
const FRAME = COMPOSER_SIDE * 2 + SIGN;
const PLACEHOLDER = "Describe a change, or / for commands";

type Status = Parameters<CustomEditor["setWorkingStatusIndicator"]>[0];

export class Composer extends CustomEditor {
  private readonly getTheme: () => Theme;
  private readonly hint: string;
  private readonly onQuit: (() => void) | undefined;
  private status: Status;
  private bottom = "";

  constructor(
    tui: TUI,
    editorTheme: EditorTheme,
    keybindings: KeybindingsManager,
    getTheme: () => Theme,
    hint = PLACEHOLDER,
    onQuit?: () => void
  ) {
    super(tui, editorTheme, keybindings, { embedWorkingStatus: true });
    this.getTheme = getTheme;
    this.hint = hint;
    this.onQuit = onQuit;
  }

  override handleInput(data: string): void {
    if (this.onQuit && matchesKey(data, "ctrl+c")) {
      this.onQuit();
      return;
    }
    super.handleInput(data);
  }

  override setWorkingStatusIndicator(status: Status): void {
    this.status = status;
  }

  override render(width: number): string[] {
    const theme = this.getTheme();
    // Pi draws the spinner in this color.
    this.borderColor = (text) => theme.fg(Fg.Accent, text);

    const lines = super.render(Math.max(1, width - FRAME));
    const bottom = lines.indexOf(this.bottom, 1);
    const side = this.border("│");
    const framed = lines.map((line, index) => {
      if (index === 0 || index === bottom) return line;
      const text =
        index === 1 && !this.getText() ? this.placeholder(line) : line;
      return ` ${side} ${index === 1 ? this.sign() : "  "}${text} ${side} `;
    });
    if (this.isShowingAutocomplete()) framed.push(this.edge("╰", "╯", width));
    return framed.map((line) => truncateToWidth(line, width, ""));
  }

  protected override renderTopBorder(width: number, hidden: number): string {
    // "Working" is clear from the spinner. Retrying and compacting need their text.
    const notice =
      this.status && !this.isWorking() ? this.status.renderInBorder(width) : "";
    return this.edge("╭", "╮", width + FRAME, notice || more("↑", hidden));
  }

  /** Closes the frame, or separates the text from the slash menu below it. */
  protected override renderBottomBorder(width: number, hidden: number): string {
    const [left, right] = this.isShowingAutocomplete() ? "├┤" : "╰╯";
    this.bottom = this.edge(left!, right!, width + FRAME, more("↓", hidden));
    return this.bottom;
  }

  override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const x = event.x - COMPOSER_SIDE - SIGN;
    return super.handleMouse({ ...event, x, width: event.width - FRAME });
  }

  private isWorking(): boolean {
    return this.status?.kind === "working";
  }

  private sign(): string {
    const spinner = this.isWorking() && this.status!.renderSpinnerInBorder(1);
    return `${spinner || this.getTheme().fg(Fg.Accent, "›")} `;
  }

  /** The first line holds only the cursor when nothing is typed. */
  private placeholder(line: string): string {
    const hint = this.getTheme().fg(Fg.Dim, this.hint);
    return truncateToWidth(
      line.trimEnd() + hint,
      visibleWidth(line),
      "...",
      true
    );
  }

  private edge(left: string, right: string, width: number, label = ""): string {
    const text = label && ` ${label} `;
    const rest = "─".repeat(Math.max(0, width - 5 - visibleWidth(text)));
    return ` ${this.border(`${left}─`)}${text}${this.border(rest + right)} `;
  }

  private border(text: string): string {
    const shell = this.getText().startsWith("!");
    return this.getTheme().fg(shell ? Fg.BashMode : Fg.Border, text);
  }
}

const more = (arrow: string, count: number): string =>
  count > 0 ? `${arrow} ${count} more` : "";
