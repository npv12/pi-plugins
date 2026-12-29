/**
 * Subagents at work, as told by @tintinweb/pi-subagents over Pi's event bus.
 * Its protocol: https://github.com/tintinweb/pi-subagents/blob/master/docs/rpc.md
 */
import { type Bus, Service } from "../../data/service.ts";
import type { Call } from "../../transcript/groups.ts";

export interface Run {
  id: string;
  /** The agent's name. */
  type: string;
  description: string;
  status:
    | "queued"
    | "running"
    | "completed"
    | "steered"
    | "aborted"
    | "stopped"
    | "error";
  startedAt: number;
  completedAt?: number;
  toolUses: number;
  result?: string;
  error?: string;
  sessionFile?: string;
  tokens?: { total: number };
  /** Includes what its own subagents spent. */
  usage?: { cost?: { total?: number } };
  /** Told to stop, but a tool call has not returned yet. */
  settling?: boolean;
  /** Known only from the session file. */
  saved?: boolean;
  /** Set when another agent or a workflow started it. Those are not shown. */
  parentAgentId?: string;
  workflowId?: string;
}

const CHANGES = [
  "created",
  "started",
  "completed",
  "failed",
  "steered",
  "compacted",
];
/** Times and counts move while something runs. */
const TICK = 1_000;

export const isActive = ({ status, settling }: Run): boolean =>
  status === "queued" || status === "running" || settling === true;

/** The session entry pi-subagents keeps of each run. */
export const SAVED_RUN = "subagents:record";

export class Runs {
  /** pi-subagents is loaded and answers. */
  connected = false;
  private readonly byId = new Map<string, Run>();
  private readonly service: Service;
  private readonly changed: () => void;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(bus: Bus, changed: () => void) {
    this.service = new Service(bus, "subagents");
    this.changed = changed;
  }

  /** Starts listening. It may load before or after us, so this asks once and also waits for its hello. */
  open(): void {
    this.close();
    this.service.on("ready", () => this.refresh());
    for (const name of CHANGES) {
      this.service.on(name, (run) => {
        this.see(run as Run);
        this.settled();
      });
    }
    this.refresh();
  }

  close(): void {
    this.service.close();
    clearInterval(this.timer);
    this.timer = undefined;
    this.byId.clear();
    this.connected = false;
  }

  get(id: string): Run | undefined {
    return this.byId.get(id);
  }

  /** A run from before a restart. One that never finished is not running any more. */
  remember(saved: Run): void {
    const known = this.byId.get(saved.id);
    if (known && !known.saved) return;
    this.byId.set(saved.id, {
      ...saved,
      toolUses: 0,
      saved: true,
      status: isActive(saved) ? "stopped" : saved.status,
      completedAt: saved.completedAt ?? saved.startedAt,
    });
  }

  /** Newest first. */
  all(): Run[] {
    return [...this.byId.values()].sort((a, b) => b.startedAt - a.startedAt);
  }

  cost(): number {
    return this.all().reduce(
      (sum, { usage }) => sum + (usage?.cost?.total ?? 0),
      0
    );
  }

  async steer(agentId: string, message: string): Promise<void> {
    await this.service.ask("steer", { agentId, message });
  }

  /** False when a tool call is still finishing. */
  async stop(agentId: string): Promise<boolean> {
    const { settled } = await this.service.ask("stop", { agentId });
    this.refresh();
    return settled !== false;
  }

  /** Also finds runs from before a restart, which the session remembers. */
  async find(agentId: string): Promise<Run> {
    return (
      this.get(agentId) ??
      ((await this.service.ask("get", { agentId })).agent as Run)
    );
  }

  private refresh(): void {
    void this.service.ask("list", {}).then(
      ({ agents }) => {
        this.connected = true;
        for (const run of agents as Run[]) this.see(run);
        this.settled();
      },
      () => {}
    ); // Not installed.
  }

  private see(run: Run): void {
    if (run.parentAgentId || run.workflowId) return;
    // Only lists say whether it is settling, so an older answer must not linger.
    this.byId.set(run.id, {
      ...this.byId.get(run.id),
      settling: undefined,
      saved: undefined,
      ...run,
    });
  }

  private settled(): void {
    const active = this.all().some(isActive);
    if (active) this.timer ??= setInterval(() => this.refresh(), TICK);
    else {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.changed();
  }
}

/** The run that a call started, asked about, or reported. */
export function runIdOf({ name, runId, result }: Call): string | undefined {
  if (runId) return runId;
  const { agentId } = (result?.details ?? {}) as { agentId?: string };
  return name === "Agent" || name === "get_subagent_result"
    ? agentId
    : undefined;
}
