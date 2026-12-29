/** How the state of a subagent or a shell looks and reads. */
import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";

import { duration } from "../core/format.ts";
import type { Run } from "../integrations/pi-subagents/runs.ts";
import { Fg } from "../kit/index.ts";

interface Look {
  icon: string;
  color: ThemeColor;
  word: string;
}

const LOOKS: Record<Run["status"] | "stopping", Look> = {
  queued: { icon: "○", color: Fg.Muted, word: "queued" },
  running: { icon: "◌", color: Fg.Warning, word: "running" },
  stopping: { icon: "◌", color: Fg.Warning, word: "stopping" },
  completed: { icon: "✓", color: Fg.Success, word: "done" },
  steered: { icon: "✓", color: Fg.Warning, word: "hit its turn limit" },
  aborted: { icon: "✕", color: Fg.Error, word: "cut off at its turn limit" },
  stopped: { icon: "■", color: Fg.Muted, word: "stopped" },
  error: { icon: "✕", color: Fg.Error, word: "failed" },
};

/** What a subagent and a command in the background have in common. */
export type State = Pick<
  Run,
  "status" | "startedAt" | "completedAt" | "settling"
>;

const lookOf = ({ status, settling }: State): Look =>
  LOOKS[settling ? "stopping" : status];

export function runIcon(theme: Theme, run: State): string {
  const { icon, color } = lookOf(run);
  return theme.fg(color, icon);
}

export function runWord(theme: Theme, run: State): string {
  const { word, color } = lookOf(run);
  return theme.fg(color, word);
}

/** Whole seconds while it counts up. */
export function runTime({ status, startedAt, completedAt }: State): string {
  if (status === "queued") return "";
  if (completedAt) return duration(completedAt - startedAt);
  const seconds = Math.floor((Date.now() - startedAt) / 1000);
  return seconds < 60 ? `${seconds}s` : duration(seconds * 1000);
}
