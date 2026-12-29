/**
 * Everything pi-sano's chat needs to know about the messages of @tintinweb/pi-subagents.
 * If an update changes them, this is the file to fix. To drop it, remove it from src/index.ts.
 */
import { plural } from "../../core/format.ts";
import type { ReportSource } from "../../transcript/groups.ts";

/** The parts we use of its `NotificationDetails`. */
interface Ended {
  id: string;
  description: string;
  status: string;
  durationMs: number;
  resultPreview: string;
}

const ENDED_BADLY = new Set(["error", "stopped", "aborted"]);

function isEnded(value: unknown): value is Ended {
  const it = value as Partial<Ended> | null | undefined;
  return (
    typeof it?.id === "string" &&
    typeof it.description === "string" &&
    typeof it.status === "string" &&
    typeof it.durationMs === "number" &&
    typeof it.resultPreview === "string"
  );
}

/** The message it adds when background agents end. Several can end in one message. */
export const subagentReports: ReportSource = {
  customType: "subagent-notification",
  read(details) {
    const others = (details as { others?: unknown } | undefined)?.others ?? [];
    const all: unknown[] = [details].concat(others);
    if (!all.every(isEnded)) return undefined;
    return all.map((agent) => ({
      // A resumed agent keeps its id, so the time tells its runs apart.
      id: `${agent.id}:${agent.durationMs}`,
      name: "finished",
      target: agent.description,
      text: agent.resultPreview,
      runId: agent.id,
      failed: ENDED_BADLY.has(agent.status),
      ms: agent.durationMs,
      did: (count) => `${plural(count, "agent")} finished`,
    }));
  },
};
