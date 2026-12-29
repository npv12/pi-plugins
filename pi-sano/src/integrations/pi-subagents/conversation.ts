/** Where a subagent's messages come from. */
import { SessionManager } from "@earendil-works/pi-coding-agent";

import type { Run } from "./runs.ts";

export type Messages = ReturnType<
  SessionManager["buildSessionProjection"]
>["messages"];

interface Manager {
  getRecord(id: string): { session?: { messages: Messages } } | undefined;
}

/** Live while pi-subagents has the run in memory, which it shares here for other extensions. Later, from its file. */
export function conversation(run: Run): () => Messages {
  let saved: Messages | undefined;
  return () => {
    const manager = (globalThis as Record<symbol, unknown>)[
      Symbol.for("pi-subagents:manager")
    ] as Manager | undefined;
    return (
      manager?.getRecord(run.id)?.session?.messages ?? (saved ??= load(run))
    );
  };
}

function load({ sessionFile }: Run): Messages {
  try {
    return sessionFile
      ? SessionManager.open(sessionFile).buildSessionProjection().messages
      : [];
  } catch {
    return []; // Deleted since. The result is still shown.
  }
}
