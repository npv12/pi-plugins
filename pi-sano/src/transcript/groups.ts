import type {
  AgentToolResult,
  MessageEndEvent,
} from "@earendil-works/pi-coding-agent";

import { TranscriptMode } from "../core/config.ts";
import { cleanLine } from "../core/format.ts";

export type ToolResult = Pick<AgentToolResult<unknown>, "content" | "details">;
export type SessionMessage = MessageEndEvent["message"];

export interface Prompt {
  /** Its first line. */
  text: string;
}

export interface Call {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: ToolResult;
  running: boolean;
  failed: boolean;
  ms?: number;
  /** What you had asked for. Calls that share the object share the prompt. */
  prompt?: Prompt;
  /** The subagent this is about, when it is a report. */
  runId?: string;
  /** Words for a folded group, when the tool is not one we know: "2 agents finished". */
  did?: (count: number) => string;
}

/** Work that ended elsewhere, told by a message instead of a tool call. */
export interface Report {
  id: string;
  /** What happened and to what: "finished", "Fix the tests". */
  name: string;
  target: string;
  text: string;
  /** The subagent it is about. */
  runId?: string;
  failed: boolean;
  ms?: number;
  did: (count: number) => string;
}

/** Reads the messages of another plugin. Everything known about that plugin stays behind this. */
export interface ReportSource {
  customType: string;
  /** Undefined when the details are not what we expect. Pi then shows the message its own way. */
  read(details: unknown): Report[] | undefined;
}

export type GroupItem = { call: Call } | { thought: string };

export interface GroupSlice {
  leader: Call;
  items: GroupItem[];
  calls: Call[];
}

interface Span {
  items: GroupItem[];
}

const UNGROUPED_IN_MEDIUM = new Set(["edit", "write"]);

function callsOf(items: readonly GroupItem[]): Call[] {
  return items.flatMap((item) => ("call" in item ? [item.call] : []));
}

export class Groups {
  readonly byId = new Map<string, Call>();
  private readonly spanOf = new Map<string, Span>();
  private readonly openByLeader = new Map<string, boolean>();
  /** The group the last finished message left open. Only messages change it. */
  private current: Span | undefined;
  /** Where calls go that Pi draws before their message has ended. */
  private drawn: Span | undefined;
  private thoughts: string[] = [];
  private prompt: Prompt | undefined;
  private readonly sources: readonly ReportSource[];

  constructor(sources: readonly ReportSource[] = []) {
    this.sources = sources;
  }

  clear(): void {
    this.byId.clear();
    this.spanOf.clear();
    this.openByLeader.clear();
    this.break();
    this.thoughts = [];
    this.prompt = undefined;
  }

  break(): void {
    this.current = undefined;
    this.drawn = undefined;
  }

  isOpen(leaderId: string): boolean | undefined {
    return this.openByLeader.get(leaderId);
  }

  setOpen(leaderId: string, open: boolean | undefined): void {
    if (open === undefined) this.openByLeader.delete(leaderId);
    else this.openByLeader.set(leaderId, open);
  }

  resetOpen(): void {
    this.openByLeader.clear();
  }

  /**
   * Runs a full redraw. Until Pi clears the chat, it also asks for what a compaction took away.
   * Those keep a group to be drawn in, but are not part of the session any more.
   */
  redraw(draw: () => void): void {
    const known = new Set(this.byId.keys());
    this.break();
    draw();
    this.break();
    for (const id of this.byId.keys()) if (!known.has(id)) this.byId.delete(id);
  }

  groupFor(call: Call, mode: TranscriptMode): GroupSlice | undefined {
    if (mode === TranscriptMode.Full) return undefined;
    const span = this.spanOf.get(call.id);
    if (!span) return undefined;

    if (mode === TranscriptMode.Low) {
      const calls = callsOf(span.items);
      const leader = calls[0];
      return leader ? { leader, items: span.items, calls } : undefined;
    }

    if (UNGROUPED_IN_MEDIUM.has(call.name)) return undefined;
    const at = span.items.findIndex(
      (item) => "call" in item && item.call === call
    );
    if (at < 0) return undefined;

    let start = at;
    while (start > 0) {
      const prev = span.items[start - 1]!;
      if ("call" in prev && UNGROUPED_IN_MEDIUM.has(prev.call.name)) break;
      start--;
    }

    let end = at + 1;
    while (end < span.items.length) {
      const next = span.items[end]!;
      if ("call" in next && UNGROUPED_IN_MEDIUM.has(next.call.name)) break;
      end++;
    }
    // Trailing thoughts right before an ungrouped edit/write belong to that edit/write, not this group.
    while (end > start && !("call" in span.items[end - 1]!)) end--;

    const items = span.items.slice(start, end);
    const calls = callsOf(items);
    const leader = calls[0];
    return leader ? { leader, items, calls } : undefined;
  }

  /** A call Pi draws. Until its message ends, its group is a guess. */
  see(id: string, name: string, args: unknown): Call {
    let call = this.byId.get(id);
    if (!call) {
      call = {
        id,
        name,
        args: {},
        running: true,
        failed: false,
        prompt: this.prompt,
      };
      this.byId.set(id, call);
      this.drawn ??= this.current ?? { items: [] };
      this.drawn.items.push({ call });
      this.spanOf.set(id, this.drawn);
    }
    if (args && typeof args === "object") {
      call.args = args as Record<string, unknown>;
    }
    return call;
  }

  /** Text is being written, so calls drawn from here on are not in the group before it. */
  textDrawn(): void {
    this.drawn = { items: [] };
  }

  /** Puts a call last in the current group, after the thoughts that led to it. */
  private place(call: Call): void {
    const guess = this.spanOf.get(call.id);
    if (guess) {
      guess.items = guess.items.filter(
        (item) => !("call" in item) || item.call !== call
      );
    }
    this.current ??= { items: [] };
    this.current.items.push(...this.thoughts.map((thought) => ({ thought })), {
      call,
    });
    this.spanOf.set(call.id, this.current);
    this.thoughts = [];
  }

  /** The reports in another plugin's message, as calls that are already done. */
  report(customType: string, details: unknown): Call[] | undefined {
    const source = this.sources.find((each) => each.customType === customType);
    return source?.read(details)?.map((report) => {
      const { id, name, target, text, runId, failed, ms, did } = report;
      return Object.assign(this.see(id, name, { description: target }), {
        result: {
          content: [{ type: "text" as const, text }],
          details: undefined,
        },
        running: false,
        failed,
        ms,
        did,
        runId,
      });
    });
  }

  settle(): void {
    for (const call of this.byId.values()) call.running = false;
  }

  message(message: SessionMessage): void {
    if (message.role === "toolResult") {
      const call = this.byId.get(message.toolCallId);
      if (call) {
        Object.assign(call, {
          result: { content: message.content, details: message.details },
          running: false,
          failed: message.isError === true,
          ms: message.durationMs ?? call.ms,
        });
      }
      return;
    }
    if (message.role === "user") {
      this.break();
      this.thoughts = [];
      this.prompt = { text: firstLineOf(message.content) };
      return;
    }
    if (
      message.role === "bashExecution" ||
      message.role === "compactionSummary" ||
      message.role === "branchSummary"
    ) {
      this.break();
      return;
    }
    if (message.role === "custom") {
      const calls = this.report(message.customType, message.details);
      if (calls) for (const call of calls) this.place(call);
      else if (message.display !== false) this.break();
      return;
    }
    if (message.role !== "assistant") return;
    for (const block of message.content) {
      if (block.type === "thinking" && block.thinking.trim()) {
        this.thoughts.push(block.thinking.trim());
      } else if (block.type === "text" && block.text.trim()) {
        this.break();
        this.thoughts = [];
      } else if (block.type === "toolCall") {
        this.place(this.see(block.id, block.name, block.arguments));
      }
    }
    this.drawn = undefined;
  }
}

/** Without the text of a skill, which Pi puts in front of what you typed. */
function firstLineOf(
  content: string | ReadonlyArray<{ type: string; text?: string }>
): string {
  const text =
    typeof content === "string"
      ? content
      : (content.find(({ type }) => type === "text")?.text ?? "");
  const typed = text.replace(/^<skill [\s\S]*?\n<\/skill>\s*/, "").trim();
  return cleanLine(typed.split("\n")[0] ?? "");
}
