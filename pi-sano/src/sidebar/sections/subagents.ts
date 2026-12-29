/** Subagents at work, and the ones that are done. Each opens over the whole screen. */
import type { App } from "../../app/app.ts";
import { type Run, isActive } from "../../integrations/pi-subagents/runs.ts";
import type { Element } from "../../kit/index.ts";
import { runsSection } from "./runs.ts";

const row = (run: Run) => ({ ...run, label: run.description });

/** Hidden without pi-subagents. */
export function subagentsSection(app: App): Element {
  const { runs, actions } = app;
  return runsSection(app, {
    title: "Subagents",
    /** Running ones first, then the queue in the order it will start. */
    getActive: () => {
      const all = runs.all().filter(isActive);
      const queued = all.filter(({ status }) => status === "queued");
      const running = all.filter(({ status }) => status !== "queued");
      return [...running, ...queued.reverse()].map(row);
    },
    getInactive: () =>
      runs
        .all()
        .filter((run) => !isActive(run))
        .map(row),
    onOpen: actions.showRun,
    isVisible: () => runs.connected,
  });
}
