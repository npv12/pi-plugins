/** Model and compaction. Chosen during a run, they wait until it ends. */
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";

import { type App, type Model } from "./app.ts";

const canApplyNow = (app: App, session: ExtensionContext): boolean =>
  !app.working && (session.isIdle() || app.compacting);

async function setModel(
  pi: ExtensionAPI,
  { ui }: ExtensionContext,
  model: Model
): Promise<void> {
  if (!(await pi.setModel(model))) {
    ui.notify(`No credentials for ${model.name}`, "error");
  }
}

export async function changeModel(
  pi: ExtensionAPI,
  app: App,
  session: ExtensionContext,
  model: Model
): Promise<void> {
  if (canApplyNow(app, session)) await setModel(pi, session, model);
  else app.pending = { ...app.pending, model };
}

export function compact(app: App, session: ExtensionContext): void {
  if (app.compacting) return;
  if (canApplyNow(app, session)) session.compact();
  else app.pending = { ...app.pending, compact: !app.pending.compact };
}

export async function applyPending(
  pi: ExtensionAPI,
  app: App,
  session: ExtensionContext
): Promise<void> {
  const { model, compact: compacts } = app.pending;
  app.pending = {};
  if (model) await setModel(pi, session, model);
  if (compacts) session.compact();
}
