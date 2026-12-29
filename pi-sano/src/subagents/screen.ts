/** A subagent over the whole screen: its conversation, and a box to steer it while it works. */
import {
  type Component,
  type Focusable,
  type Markdown,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  matchesKey,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

import type { App } from "../app/app.ts";
import { COMPOSER_SIDE, type Composer } from "../app/composer.ts";
import { plural, tokens } from "../core/format.ts";
import {
  type Messages,
  conversation,
} from "../integrations/pi-subagents/conversation.ts";
import { type Run, isActive } from "../integrations/pi-subagents/runs.ts";
import {
  Bg,
  Fg,
  MouseEventType,
  isLeftClick,
  isLeftPress,
  paintBg,
  spread,
} from "../kit/index.ts";
import { type Line, conversationLines, textOf } from "./lines.ts";
import { runTime, runWord } from "./state.ts";

const MARGIN = 2;
const BACK = " ‹ Back ";
/** Above the conversation: a blank line, the title and another blank line. */
const HEAD = 3;

export class RunScreen implements Component, Focusable {
  focused = false;
  private readonly app: App;
  private readonly tui: TUI;
  private readonly first: Run;
  private readonly composer: Composer;
  private readonly close: () => void;
  private readonly messages: () => Messages;
  private readonly opened = new Set<string>();
  private drawn = new WeakMap<object, Markdown>();
  /** Messages it has not read yet. */
  private sent: Array<{ text: string; after: number }> = [];
  private problem = "";
  /** Stop was pressed once. */
  private sure = false;
  private rows: Line[] = [];
  private top = 0;
  private height = 1;
  /** Stays at the newest line until you scroll up. */
  private following = true;
  private stopAt = 0;
  /** Where the text box is. No height when it is hidden. */
  private box = { top: 0, height: 0 };
  private width = 0;

  constructor(
    app: App,
    tui: TUI,
    run: Run,
    composer: Composer,
    close: () => void
  ) {
    this.app = app;
    this.tui = tui;
    this.first = run;
    this.composer = composer;
    this.close = close;
    this.messages = conversation(run);
    composer.onSubmit = (text) => void this.steer(text.trim());
    // Also when interrupting is on another key.
    composer.onEscape = () => this.back();
  }

  private get run(): Run {
    return this.app.runs.get(this.first.id) ?? this.first;
  }

  /** The theme can have changed, and Markdown keeps its colors. */
  invalidate(): void {
    this.drawn = new WeakMap();
  }

  /** Pressing Stop again would do nothing while it is settling. */
  private get canStop(): boolean {
    return isActive(this.run) && !this.run.settling;
  }

  render(width: number): string[] {
    const theme = this.app.getTheme();
    this.width = width;
    const foot = this.foot(width);
    this.height = Math.max(1, this.tui.terminal.rows - HEAD - foot.length);
    const messages = this.messages();
    const read = messages.filter(({ role }) => role === "user");
    this.sent = this.sent.filter(
      ({ text, after }) =>
        !read
          .slice(after)
          .some(
            (message) =>
              message.role === "user" && textOf(message.content).includes(text)
          )
    );
    this.rows = conversationLines(
      {
        theme,
        width: width - MARGIN * 2,
        cwd: this.app.session?.cwd ?? "",
        opened: this.opened,
        drawn: this.drawn,
      },
      this.run,
      messages,
      this.sent.map(({ text }) => text)
    );
    this.scrollTo(this.following ? this.rows.length : this.top);
    const body = this.rows
      .slice(this.top, this.top + this.height)
      .map(({ text }) => " ".repeat(MARGIN) + text);
    while (body.length < this.height) body.push("");
    return ["", this.head(width), "", ...body, ...foot].map((line) =>
      truncateToWidth(line, width, "...", true)
    );
  }

  private head(width: number): string {
    const theme = this.app.getTheme();
    const { run } = this;
    const facts = [
      runWord(theme, run),
      ...[
        runTime(run),
        run.toolUses ? plural(run.toolUses, "call") : "",
        run.tokens ? `${tokens(run.tokens.total)} tokens` : "",
      ]
        .filter(Boolean)
        .map((fact) => theme.fg(Fg.Muted, fact)),
    ];
    const label = this.sure ? " Press again to stop " : " Stop ";
    const stop = this.canStop
      ? `   ${this.button(label, this.sure ? "error" : "text")}`
      : "";
    const right = facts.join("   ") + stop + " ".repeat(MARGIN);
    this.stopAt = stop ? width - MARGIN - visibleWidth(label) : width;
    return spread(
      `${" ".repeat(MARGIN)}${this.button(BACK, "text")}  ${theme.bold(theme.fg(Fg.Text, run.description))}`,
      `  ${right}`,
      width
    );
  }

  private button(label: string, tone: "text" | "error"): string {
    const theme = this.app.getTheme();
    return paintBg(theme, Bg.Selected, theme.fg(tone, label));
  }

  private foot(width: number): string[] {
    const theme = this.app.getTheme();
    const { problem, composer } = this;
    const margin = " ".repeat(MARGIN);
    const active = isActive(this.run);
    const hints = [
      ...(active ? ["enter send"] : []),
      ...(this.canStop ? ["ctrl+x stop"] : []),
      "pgup pgdn scroll",
      "esc back",
    ].join("   ");
    composer.focused = this.focused;
    const above = [
      "",
      ...(problem ? [margin + theme.fg(Fg.Error, problem)] : []),
    ];
    // A half-written message stays when the run ends under it.
    const box = active || composer.getText() ? composer.render(width - 2) : [];
    this.box = { top: above.length, height: box.length };
    return [
      ...above,
      ...box.map((line) => ` ${line}`),
      " ".repeat(COMPOSER_SIDE + 1) + theme.fg(Fg.Dim, hints),
    ];
  }

  private scrollTo(top: number): void {
    const end = Math.max(0, this.rows.length - this.height);
    this.top = Math.max(0, Math.min(top, end));
    this.following = this.top === end;
  }

  private async steer(text: string): Promise<void> {
    if (!text) return;
    const message = {
      text,
      after: this.messages().filter(({ role }) => role === "user").length,
    };
    this.sent.push(message);
    this.following = true;
    await this.attempt(this.app.runs.steer(this.first.id, text), () => {
      this.sent = this.sent.filter((other) => other !== message);
      this.composer.setText(text);
    });
  }

  private back(): void {
    if (this.composer.getText()) this.composer.setText("");
    else this.close();
  }

  private stop(): void {
    if (!this.canStop) return;
    if (this.sure) void this.attempt(this.app.runs.stop(this.first.id));
    this.sure = !this.sure;
  }

  /** Pi's own messages are hidden behind this screen, so failures are shown on it. */
  private async attempt(
    work: Promise<unknown>,
    undo = () => {}
  ): Promise<void> {
    this.problem = "";
    try {
      await work;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : String(error);
      undo();
    }
    this.tui.requestRender();
  }

  handleInput(data: string): void {
    const empty = !this.composer.getText();
    if (matchesKey(data, "ctrl+x")) this.stop();
    else {
      this.sure = false;
      if (matchesKey(data, "pageUp")) this.scrollTo(this.top - this.height + 1);
      else if (matchesKey(data, "pageDown"))
        this.scrollTo(this.top + this.height - 1);
      else if (empty && matchesKey(data, "up")) this.scrollTo(this.top - 1);
      else if (empty && matchesKey(data, "down")) this.scrollTo(this.top + 1);
      else if (
        matchesKey(data, "escape") &&
        !this.composer.isShowingAutocomplete()
      )
        this.back();
      else if (isActive(this.run) || !empty) this.composer.handleInput(data);
    }
    this.tui.requestRender();
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type === MouseEventType.Wheel) {
      this.scrollTo(this.top + (event.wheelDelta ?? 0));
      return { handled: true, render: true };
    }
    const y = event.y - HEAD - this.height - this.box.top;
    if (y >= 0 && y < this.box.height) {
      const { height } = this.box;
      const x = event.x - 1;
      this.composer.handleMouse({
        ...event,
        x,
        y,
        width: event.width - 2,
        height,
      });
      return { handled: true, render: true };
    }
    if (isLeftPress(event)) return { handled: true, render: false };
    if (!isLeftClick(event)) return undefined;
    const onTitle = event.y === HEAD - 2;
    if (onTitle && event.x >= MARGIN && event.x < MARGIN + BACK.length)
      this.close();
    else if (onTitle && event.x >= this.stopAt && event.x < this.width - MARGIN)
      this.stop();
    else {
      this.sure = false;
      const row = event.y - HEAD;
      if (row >= 0 && row < this.height) {
        const press = this.rows[this.top + row]?.onPress;
        if (press) this.following = false; // What you opened stays where it is.
        press?.();
      }
    }
    return { handled: true, render: true };
  }
}
