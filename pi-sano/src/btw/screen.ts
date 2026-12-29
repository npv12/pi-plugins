/** Full-screen side conversation for pi-btw: live streaming, read-only tool calls, and multi-turn follow-ups. */
import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  type Focusable,
  Markdown,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import type { Btw, BtwMode, BtwToolCall } from "../../../pi-btw/src/api.ts";
import type { App } from "../app/app.ts";
import { COMPOSER_SIDE, type Composer } from "../app/composer.ts";
import { clean, cleanLine, plural, tokens } from "../core/format.ts";
import {
  Bg,
  Fg,
  MouseEventType,
  isLeftClick,
  isLeftPress,
  paintBg,
  spread,
} from "../kit/index.ts";

const MARGIN = 2;
const BACK = " ‹ Back ";
const HEAD = 3;
const MAX_TOOL_LINES = 30;

interface Row {
  text: string;
  onPress?: () => void;
}

interface Hit {
  start: number;
  end: number;
  onPress: () => void;
}

export class BtwScreen implements Component, Focusable {
  focused = false;
  private readonly app: App;
  private readonly tui: TUI;
  private readonly composer: Composer;
  private readonly close: () => void;
  private readonly opened = new Set<string>();
  private drawn = new Map<string, { text: string; view: Markdown }>();
  private problem = "";
  private notice = "";
  private rows: Row[] = [];
  private headerHits: Hit[] = [];
  private top = 0;
  private height = 1;
  private following = true;
  private box = { top: 0, height: 0 };

  constructor(app: App, tui: TUI, composer: Composer, close: () => void) {
    this.app = app;
    this.tui = tui;
    this.composer = composer;
    this.close = close;
    composer.onSubmit = (text) => void this.submit(text.trim());
    composer.onEscape = () => this.back();
  }

  private get btw(): Btw {
    return (
      this.app.sources.btw.data ?? {
        mode: "context",
        status: "idle",
        messages: [],
        tokens: 0,
      }
    );
  }

  private get running(): boolean {
    return this.btw.status === "running";
  }

  private get hasAnswers(): boolean {
    return this.btw.messages.some(
      (message) =>
        message.role === "assistant" && message.text.trim().length > 0
    );
  }

  invalidate(): void {
    this.drawn.clear();
  }

  render(width: number): string[] {
    const foot = this.foot(width);
    this.height = Math.max(1, this.tui.terminal.rows - HEAD - foot.length);
    this.rows = this.buildRows(Math.max(10, width - MARGIN * 2));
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
    const { btw } = this;
    this.headerHits = [];

    const modeLabel = ` ${btw.mode} `;
    const leftParts: string[] = [];
    let leftX = MARGIN;

    const addLeftButton = (
      label: string,
      tone: "text" | "accent",
      onPress: () => void
    ) => {
      const rendered = this.button(label, tone);
      const w = visibleWidth(label);
      this.headerHits.push({ start: leftX, end: leftX + w, onPress });
      leftParts.push(rendered);
      leftX += w;
    };

    addLeftButton(BACK, "text", () => this.close());
    leftParts.push("  ");
    leftX += 2;
    const title = theme.bold(theme.fg(Fg.Text, "BTW"));
    leftParts.push(title, "  ");
    leftX += 5;
    addLeftButton(modeLabel, btw.mode === "context" ? "accent" : "text", () =>
      this.toggleMode()
    );
    if (btw.model) {
      leftParts.push("  ", theme.fg(Fg.Dim, shortModel(btw.model)));
    }

    const turns = btw.messages.filter((m) => m.role === "user").length;
    const facts: string[] = [];
    if (this.running) facts.push(theme.fg(Fg.Warning, "answering"));
    else if (btw.status === "error") facts.push(theme.fg(Fg.Error, "error"));
    if (turns) facts.push(theme.fg(Fg.Muted, plural(turns, "turn")));
    if (btw.tokens)
      facts.push(theme.fg(Fg.Muted, `${tokens(btw.tokens)} tokens`));

    const rightButtons: Array<{
      label: string;
      tone: "text" | "error" | "accent";
      onPress: () => void;
    }> = [];
    if (!this.running && this.hasAnswers) {
      rightButtons.push({
        label: " Send to chat ",
        tone: "accent",
        onPress: () => void this.inject(),
      });
    }
    if (btw.messages.length > 0) {
      rightButtons.push({
        label: " New ",
        tone: "text",
        onPress: () => void this.clear(),
      });
    }
    if (this.running) {
      rightButtons.push({
        label: " Stop ",
        tone: "error",
        onPress: () => void this.stop(),
      });
    }

    const renderedRightButtons = rightButtons.map((btn) =>
      this.button(btn.label, btn.tone)
    );
    const rightText = [...facts, ...renderedRightButtons].join("  ");
    let rightX = width - MARGIN;
    for (let i = rightButtons.length - 1; i >= 0; i--) {
      const btn = rightButtons[i]!;
      const w = visibleWidth(btn.label);
      this.headerHits.push({
        start: rightX - w,
        end: rightX,
        onPress: btn.onPress,
      });
      rightX -= w + 2;
    }

    return spread(
      " ".repeat(MARGIN) + leftParts.join(""),
      `  ${rightText}${" ".repeat(MARGIN)}`,
      width
    );
  }

  private button(label: string, tone: "text" | "error" | "accent"): string {
    const theme = this.app.getTheme();
    return paintBg(theme, Bg.Selected, theme.fg(tone, label));
  }

  private buildRows(width: number): Row[] {
    const theme = this.app.getTheme();
    const { btw } = this;
    const rows: Row[] = [];

    if (!btw.messages.length) {
      const modeDesc =
        btw.mode === "context"
          ? "Sees a snapshot of your main session plus read-only repo tools."
          : "Tangent mode: no main session context, read-only repo tools only.";
      for (const line of [
        "Ask a side question without interrupting the main agent.",
        "Follow-ups stay in this thread and never enter the main context.",
        "",
        modeDesc,
      ]) {
        rows.push(
          ...wrapTextWithAnsi(theme.fg(Fg.Muted, line), width).map((text) => ({
            text,
          }))
        );
      }
      return rows;
    }

    btw.messages.forEach((message, index) => {
      if (message.role === "user") {
        rows.push({ text: "" });
        for (const line of wrapTextWithAnsi(
          theme.fg(Fg.Text, clean(message.text)),
          Math.max(1, width - 2)
        )) {
          rows.push({ text: `${theme.fg(Fg.Accent, "│")} ${line}` });
        }
        return;
      }

      if (message.tools?.length) {
        rows.push({ text: "" });
        for (const call of message.tools) {
          rows.push(...this.toolRows(call, width));
        }
      }

      const content = message.text.trim();
      if (content) {
        rows.push({ text: "" });
        const key = `${index}`;
        for (const line of this.markdown(key, content, width)) {
          rows.push({ text: line });
        }
      } else if (
        this.running &&
        index === btw.messages.length - 1 &&
        !message.tools?.length
      ) {
        rows.push({ text: "" }, { text: theme.fg(Fg.Muted, "Thinking...") });
      }
    });

    const err = this.problem || btw.problem;
    if (err) {
      rows.push({ text: "" });
      for (const line of wrapTextWithAnsi(
        theme.fg(Fg.Error, clean(err)),
        width
      )) {
        rows.push({ text: line });
      }
    }

    return rows.length && rows[0]!.text === "" ? rows.slice(1) : rows;
  }

  private toolRows(call: BtwToolCall, width: number): Row[] {
    const theme = this.app.getTheme();
    const isOpen = this.opened.has(call.id);
    const mark = theme.fg(Fg.Dim, isOpen ? "▾" : "▸");
    const name = theme.fg(
      call.status === "error" ? Fg.Error : Fg.Text,
      call.name
    );
    const target = theme.fg(Fg.Muted, formatToolArgs(call.arguments));
    const state =
      call.status === "running"
        ? `  ${theme.fg(Fg.Warning, "running")}`
        : call.status === "error"
          ? `  ${theme.fg(Fg.Error, "error")}`
          : "";
    const toggle = () => {
      if (!this.opened.delete(call.id)) this.opened.add(call.id);
      this.following = false;
    };
    const header: Row = {
      text: truncateToWidth(`${mark} ${name} ${target}${state}`, width, "..."),
      onPress: toggle,
    };
    if (!isOpen) return [header];

    const inside = "    ";
    const raw = clean(
      call.output || (call.status === "running" ? "Running..." : "(no output)")
    );
    const wrapped = raw
      .split("\n")
      .flatMap((line) =>
        line
          ? wrapTextWithAnsi(
              theme.fg(Fg.Muted, line),
              Math.max(1, width - inside.length)
            )
          : [""]
      );
    const allKey = `all:${call.id}`;
    const shown = this.opened.has(allKey)
      ? wrapped
      : wrapped.slice(0, MAX_TOOL_LINES);
    const rest = wrapped.length - shown.length;
    return [
      header,
      ...shown.map((line) => ({ text: inside + line })),
      ...(rest > 0
        ? [
            {
              text:
                inside +
                theme.fg(Fg.Accent, `View ${plural(rest, "more line")}`),
              onPress: () => {
                this.opened.add(allKey);
                this.following = false;
              },
            },
          ]
        : []),
    ];
  }

  private markdown(
    key: string,
    text: string,
    width: number
  ): readonly string[] {
    let entry = this.drawn.get(key);
    if (!entry) {
      const cwd = this.app.session?.cwd ?? "";
      const mdTheme = {
        ...getMarkdownTheme(),
        resolveLink: (href: string) => resolveLinkUrl(href, cwd),
      };
      entry = { text, view: new Markdown(text, 0, 0, mdTheme) };
      this.drawn.set(key, entry);
    } else if (entry.text !== text) {
      entry.text = text;
      entry.view.setText(text);
    }
    return entry.view.render(width);
  }

  private foot(width: number): string[] {
    const theme = this.app.getTheme();
    const margin = " ".repeat(MARGIN);
    const hints = [
      this.running ? "ctrl+x stop" : "enter send",
      "ctrl+n new",
      ...(this.running ? [] : ["ctrl+t mode"]),
      ...(!this.running && this.hasAnswers ? ["ctrl+s send to chat"] : []),
      "alt+/ or esc back",
    ].join("   ");
    this.composer.focused = this.focused;
    const above = [
      "",
      ...(this.notice ? [margin + theme.fg(Fg.Muted, this.notice)] : []),
    ];
    const box = this.composer.render(Math.max(1, width - 2));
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

  private async submit(text: string): Promise<void> {
    if (!text) return;
    if (this.running) {
      this.notice = "Wait for the current answer or press ctrl+x to stop.";
      this.composer.setText(text);
      this.tui.requestRender();
      return;
    }
    this.problem = "";
    this.notice = "";
    this.following = true;
    try {
      await this.app.sources.btw.request("ask", { text });
    } catch (error) {
      this.problem = error instanceof Error ? error.message : String(error);
      this.composer.setText(text);
    }
    this.tui.requestRender();
  }

  private async stop(): Promise<void> {
    if (!this.running) return;
    this.notice = "";
    await this.runRequest(() => this.app.sources.btw.request("stop"));
  }

  private async clear(): Promise<void> {
    this.notice = "";
    this.opened.clear();
    this.drawn.clear();
    this.following = true;
    await this.runRequest(() => this.app.sources.btw.request("clear"));
  }

  private toggleMode(): void {
    if (this.running) {
      this.notice = "Stop the current answer before switching modes.";
      this.tui.requestRender();
      return;
    }
    const next: BtwMode = this.btw.mode === "context" ? "tangent" : "context";
    this.notice = "";
    void this.runRequest(() =>
      this.app.sources.btw.request("mode", { mode: next })
    );
  }

  private async inject(): Promise<void> {
    if (this.running || !this.hasAnswers) return;
    await this.runRequest(async () => {
      await this.app.sources.btw.request("inject", { kind: "last" });
      this.notice = "Sent last answer to main chat.";
    });
  }

  private async runRequest(work: () => Promise<unknown>): Promise<void> {
    this.problem = "";
    try {
      await work();
    } catch (error) {
      this.problem = error instanceof Error ? error.message : String(error);
    }
    this.tui.requestRender();
  }

  private back(): void {
    if (this.composer.getText()) this.composer.setText("");
    else this.close();
  }

  handleInput(data: string): void {
    const empty = !this.composer.getText();
    if (matchesKey(data, "alt+/")) {
      this.close();
      return;
    }
    if (matchesKey(data, "ctrl+x")) {
      void this.stop();
    } else if (matchesKey(data, "ctrl+n")) {
      void this.clear();
    } else if (matchesKey(data, "ctrl+t")) {
      this.toggleMode();
    } else if (matchesKey(data, "ctrl+s")) {
      void this.inject();
    } else if (matchesKey(data, "pageUp")) {
      this.scrollTo(this.top - this.height + 1);
    } else if (matchesKey(data, "pageDown")) {
      this.scrollTo(this.top + this.height - 1);
    } else if (empty && matchesKey(data, "up")) {
      this.scrollTo(this.top - 1);
    } else if (empty && matchesKey(data, "down")) {
      this.scrollTo(this.top + 1);
    } else if (
      matchesKey(data, "escape") &&
      !this.composer.isShowingAutocomplete()
    ) {
      this.back();
    } else {
      this.notice = "";
      this.composer.handleInput(data);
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
      this.composer.handleMouse({
        ...event,
        x: event.x - 1,
        y,
        width: event.width - 2,
        height: this.box.height,
      });
      return { handled: true, render: true };
    }
    if (isLeftPress(event)) return { handled: true, render: false };
    if (!isLeftClick(event)) return undefined;

    if (event.y === HEAD - 2) {
      const hit = this.headerHits.find(
        ({ start, end }) => event.x >= start && event.x < end
      );
      if (hit) {
        hit.onPress();
        return { handled: true, render: true };
      }
      return { handled: true, render: false };
    }

    const row = event.y - HEAD;
    if (row >= 0 && row < this.height) {
      this.rows[this.top + row]?.onPress?.();
    }
    return { handled: true, render: true };
  }
}

function resolveLinkUrl(href: string, cwd: string): string | undefined {
  if (/^(https?|mailto|file):/i.test(href)) return href;
  const filePath = href.replace(/(:\d+(:\d+)?|#L\d+(-L?\d+)?)$/, "");
  if (!filePath) return undefined;
  const absolutePath = isAbsolute(filePath)
    ? filePath
    : cwd
      ? resolve(cwd, filePath)
      : undefined;
  return absolutePath && existsSync(absolutePath)
    ? pathToFileURL(absolutePath).href
    : undefined;
}

function shortModel(model: string): string {
  const parts = model.split("/");
  return parts.at(-1) ?? model;
}

function formatToolArgs(args: Record<string, unknown>): string {
  const preferred = args.path ?? args.pattern ?? args.glob ?? args.query;
  if (typeof preferred === "string" && preferred.trim()) {
    return cleanLine(preferred);
  }
  const entries = Object.entries(args)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`);
  return cleanLine(entries.join(" "));
}
