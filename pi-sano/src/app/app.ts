/** What every part of the sidebar and the popups can see and do. `lifecycle.ts` builds the one instance. */
import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";

import type { Btw } from "../../../pi-btw/src/api.ts";
import type { Caffeinate } from "../../../pi-caffeinate/src/api.ts";
import type { Context } from "../../../pi-context/src/api.ts";
import type { Git } from "../../../pi-git/src/api.ts";
import type { Links } from "../../../pi-links/src/api.ts";
import type { Quota } from "../../../pi-quota/src/api.ts";
import type { Recap } from "../../../pi-recap/src/api.ts";
import type { Shells } from "../../../pi-shells/src/api.ts";
import type { Config } from "../core/config.ts";
import type { Plugin } from "../data/plugins.ts";
import type { Servers } from "../data/servers.ts";
import type { Source } from "../data/source.ts";
import { plainModelName } from "../integrations/pi-claude-code.ts";
import type { Runs } from "../integrations/pi-subagents/runs.ts";
import type { Call, Groups } from "../transcript/groups.ts";

export type Model = NonNullable<ExtensionContext["model"]>;

/** Chosen during a run, applied when it ends. */
export interface Pending {
  model?: Model;
  compact?: boolean;
}

/** Served by other plugins. Each `data` stays undefined when its plugin is not installed. */
export interface Sources {
  git: Source<Git>;
  links: Source<Links>;
  context: Source<Context>;
  quota: Source<Quota>;
  recap: Source<Recap>;
  shells: Source<Shells>;
  caffeinate: Source<Caffeinate>;
  btw: Source<Btw>;
}

export interface App {
  // State, read while drawing.
  getTheme: () => Theme;
  readonly session: ExtensionContext | undefined;
  readonly config: Readonly<Config>;
  readonly groups: Groups;
  readonly sources: Sources;
  readonly runs: Runs;
  /** Extensions added to Pi. */
  readonly plugins: readonly Plugin[];
  readonly servers: Servers;
  readonly working: boolean;
  readonly compacting: boolean;
  pending: Pending;
  /** Lists showing all their rows, and prompts showing their calls. */
  readonly expanded: Set<unknown>;
  redraw: () => void;
  readonly actions: Actions;
}

export interface Actions {
  chooseModel(): void;
  compact(): void;
  showContext(): void;
  showQuota(): void;
  showRecaps(): void;
  showCall(call: Call): void;
  showThought(thought: string): void;
  /** Opens a subagent over the whole screen. */
  showRun(id: string): void;
  showShell(id: string): void;
  /** Opens the parallel side conversation over the whole screen. */
  showBtw(): void;
  /** Changes, instructions and plugins. */
  showDetails(): void;
  openLink(url: string): void;
  /** Puts it in the text box. */
  useSkill(name: string): void;
  /** Gives the sidebar the keyboard. */
  focusSidebar(): void;
  /** Asks before shutting down Pi. */
  confirmQuit(): void;
}

/** What the next request will use: a choice made during a run, or the current one. */
export const nextModel = ({ pending, session }: App): Model | undefined =>
  pending.model ?? session?.model;

export function nextModelName(app: App): string | undefined {
  const model = nextModel(app);
  return model && plainModelName(model.name);
}

/** Opens a closed list or prompt, and closes an open one. */
export function toggleExpanded({ expanded, redraw }: App, key: unknown): void {
  if (!expanded.delete(key)) expanded.add(key);
  redraw();
}
