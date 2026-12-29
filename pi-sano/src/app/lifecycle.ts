import {
  type ExtensionAPI,
  type ExtensionContext,
  type Theme,
  getAgentDir,
  sessionEntryToContextMessages,
} from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { join } from "node:path";

import {
  type Config,
  TRANSCRIPT_MODES,
  TranscriptMode,
  cycle,
  loadConfig,
  saveConfig,
} from "../core/config.ts";
import { Groups, type ReportSource } from "../transcript/groups.ts";
import { createReportRenderer } from "../transcript/reports.ts";
import {
  type TranscriptDeps,
  createToolRenderer,
} from "../transcript/tool-renderer.ts";
import { Composer } from "./composer.ts";
import { Footer } from "./footer.ts";

const SAVE_DELAY_MS = 300;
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
  let working = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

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

  const updateConfig = (change: Partial<Config>): void => {
    Object.assign(config, change);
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
    for (const entry of ctx.sessionManager.buildContextEntries()) {
      for (const message of sessionEntryToContextMessages(entry)) {
        groups.message(message);
      }
    }
    // Redrawing makes Pi ask for calls that were compacted away. They must not join a live group.
    groups.break();
    tui?.invalidate();
    groups.break();
    if (!working) groups.settle();
    render();
  };

  const syncThinkingLabel = (): void => {
    ctx?.ui.setHiddenThinkingLabel(
      config.mode === TranscriptMode.Full ? undefined : ""
    );
  };

  const setMode = (next: Config["mode"]): void => {
    updateConfig({ mode: next });
    syncThinkingLabel();
    ctx?.ui.notify(`Transcript: ${next}`, "info");
  };

  const open = (session: ExtensionContext): void => {
    ctx = session;
    lastTheme = session.ui.theme;

    session.ui.setHeader(() => EMPTY_HEADER);
    syncThinkingLabel();
    session.ui.setEditorComponent(
      (host, editorTheme, keys) =>
        new Composer(host, editorTheme, keys, getTheme)
    );
    session.ui.setFooter((host, _theme, footerData) => {
      tui = host;
      return new Footer({
        getTheme,
        footerData,
        onBranchChange: render,
        onCycleMode: () => setMode(cycle(TRANSCRIPT_MODES, config.mode)),
        onToggleSidebar: () => updateConfig({ sidebar: !config.sidebar }),
        getState: () => ({
          cwd: ctx?.cwd ?? "",
          modelName: ctx?.model?.name,
          reasoning: ctx?.model?.reasoning ?? false,
          thinkingLevel: ctx?.thinkingLevel ?? pi.getThinkingLevel(),
          mode: config.mode,
          sidebarVisible: false,
        }),
      });
    });
    replay();
  };

  const close = (): void => {
    flushSave();
    if (ctx) {
      ctx.ui.setHeader(undefined);
      ctx.ui.setFooter(undefined);
      ctx.ui.setEditorComponent(undefined);
      ctx.ui.setHiddenThinkingLabel(undefined);
    }
    groups.clear();
    working = false;
    ctx = undefined;
    tui = undefined;
  };

  const transcript: TranscriptDeps = {
    groups,
    getMode: () => config.mode,
    onRender: render,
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
    description: "Toggle the sidebar",
    handler: () => updateConfig({ sidebar: !config.sidebar }),
  });

  pi.on("session_start", (_event, session) => {
    close();
    if (session.mode === "tui") open(session);
  });
  pi.on("session_shutdown", close);
  pi.on("session_tree", replay);
  pi.on("session_compact", replay);
  pi.on("agent_start", () => {
    working = true;
    render();
  });
  pi.on("agent_settled", () => {
    working = false;
    groups.settle();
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
