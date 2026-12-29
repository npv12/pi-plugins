import {
  type ExtensionAPI,
  type ExtensionContext,
  type Theme,
  getAgentDir,
  sessionEntryToContextMessages,
} from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import { join } from "node:path";

import type { Btw } from "../../../pi-btw/src/api.ts";
import type { Caffeinate } from "../../../pi-caffeinate/src/api.ts";
import type { Context } from "../../../pi-context/src/api.ts";
import type { Git } from "../../../pi-git/src/api.ts";
import type { Links } from "../../../pi-links/src/api.ts";
import type { Quota } from "../../../pi-quota/src/api.ts";
import type { Recap } from "../../../pi-recap/src/api.ts";
import type { Shells } from "../../../pi-shells/src/api.ts";
import {
  type Config,
  TRANSCRIPT_MODES,
  Tabs,
  TranscriptMode,
  cycle,
  loadConfig,
  saveConfig,
  sidebarColumns,
} from "../core/config.ts";
import { type Plugin, findPlugins } from "../data/plugins.ts";
import { Servers } from "../data/servers.ts";
import { Source } from "../data/source.ts";
import {
  type Run,
  Runs,
  SAVED_RUN,
} from "../integrations/pi-subagents/runs.ts";
import { type Workspace, mountWorkspace } from "../sidebar/workspace.ts";
import { Groups, type ReportSource } from "../transcript/groups.ts";
import { createReportRenderer } from "../transcript/reports.ts";
import {
  type TranscriptDeps,
  createToolRenderer,
} from "../transcript/tool-renderer.ts";
import { createActions } from "./actions.ts";
import { type App, nextModel, nextModelName } from "./app.ts";
import { applyPending } from "./changes.ts";
import { Composer } from "./composer.ts";
import { Footer } from "./footer.ts";

const SAVE_DELAY_MS = 300;
/** Asking every provider can take a minute. */
const QUOTA_TIMEOUT_MS = 65_000;
const EMPTY_HEADER = { render: () => [] as string[], invalidate() {} };

export interface AppOptions {
  configPath?: string;
  /** Other plugins whose messages join the tool calls in chat. */
  reports?: readonly ReportSource[];
}

export function attachApp(pi: ExtensionAPI, options: AppOptions = {}): void {
  const configPath = options.configPath ?? join(getAgentDir(), "pi-sano.json");
  const config = loadConfig(configPath);
  const reports = options.reports ?? [];
  const groups = new Groups(reports);

  let ctx: ExtensionContext | undefined;
  let lastTheme: Theme | undefined;
  let tui: TUI | undefined;
  let composer: Composer | undefined;
  let editorTheme: EditorTheme | undefined;
  let workspace: Workspace | undefined;
  let working = false;
  let compacting = false;
  let plugins: readonly Plugin[] = [];
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let unsubBtwOpen: (() => void) | undefined;

  const getTheme = (): Theme => {
    const active = ctx?.ui.theme ?? lastTheme;
    if (!active) throw new Error("Theme requested before session opened.");
    lastTheme = active;
    return active;
  };

  const render = (): void => {
    tui?.requestRender();
  };

  const flushSave = (): void => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    saveConfig(configPath, config);
  };

  const canDock = (sidebar = config.sidebar): boolean =>
    tui !== undefined &&
    workspace?.mounted() === true &&
    sidebarColumns({ ...config, sidebar }, tui.terminal.columns) > 0;

  const focusComposer = (): void => {
    if (composer) tui?.setFocus(composer);
  };

  const focusSidebar = (): void => {
    dock();
    if (!workspace || !canDock(true)) return;
    if (!config.sidebar) updateConfig({ sidebar: true });
    tui?.setFocus(workspace.tabs);
  };

  const resizeSidebar = (requested: number): void => {
    if (!tui) return;
    const clamped = sidebarColumns(
      { ...config, sidebar: true, sidebarWidth: requested },
      tui.terminal.columns
    );
    if (clamped <= 0 || clamped === config.sidebarWidth) return;
    updateConfig({ sidebarWidth: clamped });
  };

  const updateConfig = (change: Partial<Config>): void => {
    Object.assign(config, change);
    if (!config.sidebar && workspace?.tabs.focused) focusComposer();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      saveConfig(configPath, config);
    }, SAVE_DELAY_MS);
    tui?.invalidate();
    render();
  };

  const replay = (): void => {
    if (!ctx) return;
    groups.clear();
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "custom" && entry.customType === SAVED_RUN) {
        runs.remember(entry.data as Run);
      }
    }
    for (const entry of ctx.sessionManager.buildContextEntries()) {
      for (const message of sessionEntryToContextMessages(entry)) {
        groups.message(message);
      }
    }
    groups.redraw(() => tui?.invalidate());
    if (!working) groups.settle();
    render();
  };

  const syncThinkingLabel = (): void => {
    ctx?.ui.setHiddenThinkingLabel(
      config.mode === TranscriptMode.Full ? undefined : ""
    );
  };

  const setMode = (next: Config["mode"]): void => {
    groups.resetOpen();
    updateConfig({ mode: next });
    syncThinkingLabel();
    ctx?.ui.notify(`Transcript: ${next}`, "info");
  };

  const sources = {
    git: new Source<Git>(pi.events, "git", render),
    links: new Source<Links>(pi.events, "links", render),
    context: new Source<Context>(pi.events, "context", render),
    quota: new Source<Quota>(pi.events, "quota", render, QUOTA_TIMEOUT_MS),
    recap: new Source<Recap>(pi.events, "recap", render),
    shells: new Source<Shells>(pi.events, "shells", render),
    caffeinate: new Source<Caffeinate>(pi.events, "caffeinate", render),
    btw: new Source<Btw>(pi.events, "btw", render),
  };
  const runs = new Runs(pi.events, render);
  const servers = new Servers(pi, render);

  const app: App = {
    getTheme,
    config,
    groups,
    sources,
    runs,
    servers,
    pending: {},
    expanded: new Set(),
    redraw: render,
    get session() {
      return ctx;
    },
    get working() {
      return working;
    },
    get compacting() {
      return compacting;
    },
    get plugins() {
      return plugins;
    },
    get actions() {
      return actions;
    },
  };

  const actions = createActions(pi, app, {
    focusSidebar,
    focusComposer,
    newComposer: (host, keys, hint) =>
      editorTheme && new Composer(host, editorTheme, keys, getTheme, hint),
  });

  /** Reads settings and folders, so it is done once per session. */
  const findExtensions = async (session: ExtensionContext): Promise<void> => {
    const found = await findPlugins(session.cwd, session.isProjectTrusted());
    if (ctx !== session) return;
    plugins = found;
    render();
  };

  /** Puts the sidebar in place, also after Pi has dropped it to leave fullscreen. */
  const dock = (): void => {
    if (!tui || workspace?.mounted()) return;
    workspace = mountWorkspace(tui, {
      app,
      onSelectTab: (tab) => updateConfig({ tab }),
      onResize: resizeSidebar,
      onExit: focusComposer,
      onQuit: actions.confirmQuit,
    });
  };

  const toggleSidebar = (): void => {
    const show = !canDock();
    if (show) dock();
    updateConfig({ sidebar: show });
  };

  const open = (session: ExtensionContext): void => {
    ctx = session;
    lastTheme = session.ui.theme;

    session.ui.setHeader(() => EMPTY_HEADER);
    syncThinkingLabel();
    session.ui.setEditorComponent((host, theme, keys) => {
      editorTheme = theme;
      return (composer = new Composer(
        host,
        theme,
        keys,
        getTheme,
        undefined,
        actions.confirmQuit
      ));
    });
    session.ui.setFooter((host, _theme, footerData) => {
      tui = host;
      return new Footer({
        getTheme,
        footerData,
        onBranchChange: render,
        onCycleMode: () => setMode(cycle(TRANSCRIPT_MODES, config.mode)),
        onToggleAwake: () => void sources.caffeinate.refresh("toggle"),
        onToggleSidebar: toggleSidebar,
        getState: () => ({
          cwd: ctx?.cwd ?? "",
          modelName: nextModelName(app),
          reasoning: nextModel(app)?.reasoning ?? false,
          thinkingLevel: ctx?.thinkingLevel ?? "off",
          changedFiles: sources.git.data?.repository?.files.length,
          mode: config.mode,
          awake: sources.caffeinate.data?.on,
          sidebarVisible: canDock(),
        }),
      });
    });
    dock();
    runs.open();
    servers.open(session);
    for (const source of Object.values(sources)) source.open();
    unsubBtwOpen = pi.events.on("btw:open", () => {
      if (ctx) actions.showBtw();
    });
    replay();
    void findExtensions(session).catch(() => {}); // The list stays empty.
  };

  const close = (): void => {
    flushSave();
    unsubBtwOpen?.();
    unsubBtwOpen = undefined;
    workspace?.undo();
    workspace = undefined;
    if (ctx) {
      ctx.ui.setHeader(undefined);
      ctx.ui.setFooter(undefined);
      ctx.ui.setEditorComponent(undefined);
      ctx.ui.setHiddenThinkingLabel(undefined);
    }
    groups.clear();
    runs.close();
    servers.close();
    for (const source of Object.values(sources)) source.close();
    app.pending = {};
    app.expanded.clear();
    composer = undefined;
    plugins = [];
    working = false;
    compacting = false;
    ctx = undefined;
    tui = undefined;
  };

  const transcript: TranscriptDeps = {
    groups,
    getMode: () => config.mode,
    onRender: render,
    onOpenCall: actions.showCall,
    onOpenThought: actions.showThought,
  };
  pi.registerToolRenderer(createToolRenderer(transcript));
  const drawReport = createReportRenderer(transcript, () => ctx?.cwd ?? "");
  for (const { customType } of reports) {
    pi.registerMessageRenderer(customType, drawReport);
  }

  /** Draws an accent bar beside user messages without altering the stored message. */
  pi.registerMarkdownTransformer((text) => text.replace(/^/gm, "> "), {
    messageTypes: ["user"],
  });

  pi.registerShortcut("ctrl+shift+v", {
    description: `Switch transcript mode (${TRANSCRIPT_MODES.join(", ")})`,
    handler: () => setMode(cycle(TRANSCRIPT_MODES, config.mode)),
  });

  pi.registerCommand("verbosity", {
    description: `Set transcript mode (${TRANSCRIPT_MODES.join(", ")})`,
    handler: async (args) => {
      const requested = args.trim();
      const match = TRANSCRIPT_MODES.find((m) => m === requested);
      setMode(match ?? cycle(TRANSCRIPT_MODES, config.mode));
    },
  });

  pi.registerShortcut("ctrl+shift+i", {
    description: "Move the keyboard to the sidebar and back",
    handler: () => (workspace?.tabs.focused ? focusComposer() : focusSidebar()),
  });

  pi.registerShortcut("ctrl+shift+a", {
    description: "Search what the agent did",
    handler: () => {
      updateConfig({ sidebar: true, tab: Tabs.Activity });
      focusSidebar();
    },
  });

  pi.registerShortcut("alt+/", {
    description: "Open the parallel /btw side conversation",
    handler: () => {
      if (sources.btw.data !== undefined) actions.showBtw();
    },
  });

  pi.on("session_start", (_event, session) => {
    close();
    if (session.mode === "tui") open(session);
  });
  pi.on("session_shutdown", close);
  pi.on("session_tree", replay);
  const setCompacting = (now: boolean): void => {
    compacting = now;
    render();
  };
  pi.on("session_before_compact", () => setCompacting(true));
  pi.on("session_compact_failed", () => setCompacting(false));
  pi.on("session_compact", async (_event, session) => {
    setCompacting(false);
    replay();
    if (!working) await applyPending(pi, app, session);
  });
  pi.on("agent_start", () => {
    working = true;
    render();
  });
  pi.on("agent_settled", async (_event, session) => {
    working = false;
    groups.settle();
    await applyPending(pi, app, session);
    render();
  });
  pi.on("message_update", ({ assistantMessageEvent: event }) => {
    if (event.type === "text_delta" && event.delta.trim()) {
      groups.textDrawn();
    }
  });
  pi.on("message_end", ({ message }) => {
    groups.message(message);
    render();
  });
  pi.on("model_select", render);
  pi.on("thinking_level_select", render);
  pi.on("session_info_changed", render);
}
