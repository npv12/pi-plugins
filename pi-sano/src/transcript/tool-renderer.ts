import type {
  AgentToolResult,
  Theme,
  ToolRenderResultOptions,
  ToolRendererResolver,
} from "@earendil-works/pi-coding-agent";
import {
  Box,
  type Component,
  Container,
  Text,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

import { TranscriptMode } from "../core/config.ts";
import { cleanLine, duration, plural } from "../core/format.ts";
import {
  Bg,
  Fg,
  drawBox,
  isLeftClick,
  isLeftPress,
  spread,
} from "../kit/index.ts";
import {
  callLabel,
  callTarget,
  firstErrorLine,
  summarizeCalls,
  toolOutput,
} from "./describe.ts";
import type {
  Call,
  GroupItem,
  GroupSlice,
  Groups,
  ToolResult,
} from "./groups.ts";

/** Pi does not export these two. */
type ToolRenderer = NonNullable<ReturnType<ToolRendererResolver>>;
export type ToolRenderContext = Parameters<
  NonNullable<ToolRenderer["renderCall"]>
>[2];

export interface TranscriptDeps {
  groups: Groups;
  getMode: () => TranscriptMode;
  onRender: () => void;
  onOpenCall?: (call: Call) => void;
  onOpenThought?: (thought: string) => void;
}

/** Border, summary, and the divider or the lower border. */
const HEADER_ROWS = 3;
const MAX_NAME_WIDTH = 10;
const FALLBACK_PREVIEW_LINES = 10;
const NOTHING: Component = { render: () => [], invalidate() {} };

/** How many failed, and which. A single call is already named by the summary. */
function failureNote(calls: readonly Call[], cwd: string): string {
  const failed = calls.filter((call) => call.failed);
  if (!failed.length) return "";
  const count = `${failed.length} failed`;
  if (calls.length === 1) return count;
  const names = failed.map((call) => callTarget(call, cwd) || callLabel(call));
  return `${count}: ${names.join(", ")}`;
}

/** Empty, or two spaces and the time. */
function took(theme: Theme, calls: readonly Call[]): string {
  if (calls.some((call) => call.running)) {
    return theme.fg(Fg.Warning, "  running");
  }
  const timed = calls.filter((call) => call.ms !== undefined);
  if (!timed.length) return "";
  const total = timed.reduce((sum, call) => sum + call.ms!, 0);
  return theme.fg(Fg.Dim, `  ${duration(total)}`);
}

function renderSummary(
  theme: Theme,
  calls: readonly Call[],
  cwd: string,
  open: boolean,
  width: number
): string {
  const running = calls.find((call) => call.running);
  const named = running ?? (calls.length === 1 ? calls[0] : undefined);
  const title = named
    ? `${callLabel(named)} ${callTarget(named, cwd)}`
    : summarizeCalls(calls);
  const failure = truncateToWidth(
    failureNote(calls, cwd),
    Math.floor(width / 2),
    "..."
  );
  return spread(
    `${theme.fg(Fg.Text, open ? "▾" : "›")} ${theme.fg(Fg.Muted, title)}`,
    `${failure && `  ${theme.fg(Fg.Error, failure)}`}${took(theme, calls)}`,
    width
  );
}

function renderGroupItems(
  theme: Theme,
  group: GroupSlice,
  cwd: string,
  width: number
): string[] {
  const names = group.items.map((item) =>
    "call" in item ? callLabel(item.call) : "think"
  );
  const column = Math.min(
    MAX_NAME_WIDTH,
    Math.max(0, ...names.map((name) => name.length))
  );
  return group.items.map((item) => {
    if (!("call" in item)) {
      const thought = cleanLine(item.thought.replace(/[*#`]/g, ""));
      const line = `${"think".padEnd(column)}  ${theme.italic(thought)}`;
      return truncateToWidth(theme.fg(Fg.Dim, line), width, "...", true);
    }
    const { call } = item;
    const name = truncateToWidth(callLabel(call), column, "...", true);
    const time = took(theme, [call]);
    let target = callTarget(call, cwd);
    let error = "";
    if (call.failed) {
      error = firstErrorLine(call);
      // A long target leaves the error at least half of the line.
      const room = width - column - 4 - visibleWidth(time);
      const most = Math.max(Math.floor(room / 2), room - visibleWidth(error));
      target = truncateToWidth(target, most, "...");
      error = `  ${theme.fg(Fg.Error, error)}`;
    }
    return spread(
      `${theme.fg(call.failed ? Fg.Error : Fg.Text, name)}  ${theme.fg(Fg.Muted, target)}${error}`,
      time,
      width
    );
  });
}

function renderFallbackCall(
  name: string,
  args: Record<string, unknown>,
  theme: Theme
): Component {
  const json = JSON.stringify(args, null, 2);
  const head = theme.fg(Fg.ToolTitle, theme.bold(name));
  return new Text(json ? `${head}\n\n${json}` : head, 0, 0);
}

function renderFallbackResult(
  call: Call,
  theme: Theme,
  expanded: boolean
): Component | undefined {
  const output = toolOutput(call);
  if (!output) return undefined;
  const lines = output.split("\n");
  const shown = expanded ? lines : lines.slice(0, FALLBACK_PREVIEW_LINES);
  const rest = lines.length - shown.length;
  const body = shown.map((line) => theme.fg(Fg.ToolOutput, line)).join("\n");
  return new Text(
    rest > 0
      ? `${body}\n${theme.fg(Fg.Muted, `... (${plural(rest, "more line")})`)}`
      : body,
    0,
    0
  );
}

export class ToolView implements Component {
  private readonly deps: TranscriptDeps;
  private readonly native: ToolRenderer | undefined;
  private call: Call;
  private theme: Theme;
  private callCtx: ToolRenderContext;
  private resultData?: {
    result: AgentToolResult<unknown>;
    options: ToolRenderResultOptions;
    ctx: ToolRenderContext;
  };
  private nativeCall?: Component;
  private nativeResult?: Component;
  private expanded: boolean | undefined;
  private hasSummaryHeader = false;
  /** Drawn below the summary, one line each. */
  private shownItems: readonly GroupItem[] = [];

  constructor(
    deps: TranscriptDeps,
    native: ToolRenderer | undefined,
    call: Call,
    theme: Theme,
    callCtx: ToolRenderContext
  ) {
    this.deps = deps;
    this.native = native;
    this.call = call;
    this.theme = theme;
    this.callCtx = callCtx;
  }

  updateCall(call: Call, theme: Theme, ctx: ToolRenderContext): void {
    this.call = call;
    this.theme = theme;
    this.callCtx = ctx;
    if (this.expanded !== undefined && ctx.expanded !== this.expanded) {
      // Ctrl+O changes every card, a click only this one.
      this.deps.groups.setOpen(call.id, undefined);
    }
    this.expanded = ctx.expanded;
  }

  updateResult(
    result: AgentToolResult<unknown>,
    options: ToolRenderResultOptions,
    theme: Theme,
    ctx: ToolRenderContext
  ): void {
    this.theme = theme;
    this.resultData = { result, options, ctx };
  }

  invalidate(): void {
    this.nativeCall?.invalidate();
    this.nativeResult?.invalidate();
  }

  render(width: number): readonly string[] {
    const mode = this.deps.getMode();
    const group = this.deps.groups.groupFor(this.call, mode);
    if (!group) {
      this.hasSummaryHeader = false;
      return this.renderNative(width);
    }
    if (group.leader !== this.call) {
      this.hasSummaryHeader = false;
      return [];
    }

    const margin = this.callCtx.outputPad;
    const inner = Math.max(0, width - margin * 2);
    const edge = " ".repeat(margin);
    const open =
      this.deps.groups.isOpen(group.leader.id) ?? this.expanded ?? false;
    this.hasSummaryHeader = true;
    this.shownItems = open ? group.items : [];

    const { theme } = this;
    const { cwd } = this.callCtx;
    const text = Math.max(0, inner - 4);
    return drawBox(
      theme,
      inner,
      [renderSummary(theme, group.calls, cwd, open, text)],
      open ? renderGroupItems(theme, group, cwd, text) : []
    ).map((line) => edge + line);
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (!this.hasSummaryHeader) return undefined;
    const item = this.shownItems[event.y - HEADER_ROWS];
    if (isLeftPress(event)) return { handled: true };
    if (!isLeftClick(event)) return undefined;
    if (!item) this.toggle();
    else if ("call" in item) this.deps.onOpenCall?.(item.call);
    else this.deps.onOpenThought?.(item.thought);
    return { handled: true };
  }

  private toggle(): void {
    const { groups, getMode, onRender } = this.deps;
    const group = groups.groupFor(this.call, getMode());
    if (!group) return;
    const open = groups.isOpen(group.leader.id) ?? this.expanded ?? false;
    groups.setOpen(group.leader.id, !open);
    onRender();
  }

  private renderNative(width: number): readonly string[] {
    const callComponent = this.native?.renderCall
      ? this.native.renderCall(this.call.args, this.theme, {
          ...this.callCtx,
          lastComponent: this.nativeCall,
        })
      : renderFallbackCall(this.call.name, this.call.args, this.theme);
    this.nativeCall = callComponent;

    let resultComponent: Component | undefined;
    if (this.resultData) {
      const { result, options, ctx } = this.resultData;
      resultComponent = this.native?.renderResult
        ? this.native.renderResult(result, options, this.theme, {
            ...ctx,
            lastComponent: this.nativeResult,
          })
        : renderFallbackResult(this.call, this.theme, options.expanded);
      this.nativeResult = resultComponent;
    } else if (this.call.result) {
      resultComponent = renderFallbackResult(
        this.call,
        this.theme,
        this.callCtx.expanded
      );
      this.nativeResult = resultComponent;
    }

    if (this.native?.renderShell === "self") {
      const container = new Container();
      container.addChild(callComponent);
      if (resultComponent) container.addChild(resultComponent);
      return container.render(width);
    }

    const bgToken = this.call.running
      ? Bg.ToolPending
      : this.call.failed
        ? Bg.ToolError
        : Bg.ToolSuccess;
    const box = new Box(this.callCtx.outputPad, 1, (text) =>
      this.theme.bg(bgToken, text)
    );
    box.addChild(callComponent);
    if (resultComponent) box.addChild(resultComponent);
    return box.render(width);
  }
}

export function createToolRenderer(deps: TranscriptDeps): ToolRendererResolver {
  const views = new WeakMap<Call, ToolView>();

  return (name, next) => {
    const theirs = next();

    return {
      renderShell: "self",
      renderCall(args, theme, context) {
        const call = deps.groups.see(context.toolCallId, name, args);
        const view =
          context.lastComponent instanceof ToolView
            ? context.lastComponent
            : new ToolView(deps, theirs, call, theme, context);
        view.updateCall(call, theme, context);
        views.set(call, view);
        return view;
      },
      renderResult(result, options, theme, context) {
        const call = deps.groups.byId.get(context.toolCallId);
        if (call) {
          Object.assign(call, {
            result: result as ToolResult,
            running: options.isPartial,
            failed: context.isError,
            ms: context.durationMs,
          });
          views.get(call)?.updateResult(result, options, theme, context);
        }
        return NOTHING;
      },
    };
  };
}
