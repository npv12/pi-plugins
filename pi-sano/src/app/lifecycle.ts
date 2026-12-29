import {
  type ExtensionAPI,
  type ExtensionContext,
  type Theme,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { join } from "node:path";

import {
  type Config,
  TRANSCRIPT_MODES,
  cycle,
  loadConfig,
  saveConfig,
} from "../core/config.ts";
import { Composer } from "./composer.ts";
import { Footer } from "./footer.ts";

const SAVE_DELAY_MS = 300;
const EMPTY_HEADER = { render: () => [] as string[], invalidate() {} };

export interface AppOptions {
  configPath?: string;
}

export function attachApp(pi: ExtensionAPI, options: AppOptions = {}): void {
  const configPath = options.configPath ?? join(getAgentDir(), "pi-sano.json");
  const config = loadConfig(configPath);

  let ctx: ExtensionContext | undefined;
  let lastTheme: Theme | undefined;
  let tui: TUI | undefined;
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
    render();
  };

  const open = (session: ExtensionContext): void => {
    ctx = session;
    lastTheme = session.ui.theme;

    session.ui.setHeader(() => EMPTY_HEADER);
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
        onCycleMode: () =>
          updateConfig({ mode: cycle(TRANSCRIPT_MODES, config.mode) }),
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
  };

  const close = (): void => {
    flushSave();
    if (ctx) {
      ctx.ui.setHeader(undefined);
      ctx.ui.setFooter(undefined);
      ctx.ui.setEditorComponent(undefined);
    }
    ctx = undefined;
    tui = undefined;
  };

  pi.registerShortcut("ctrl+shift+v", {
    description: `Switch transcript mode (${TRANSCRIPT_MODES.join(", ")})`,
    handler: () => updateConfig({ mode: cycle(TRANSCRIPT_MODES, config.mode) }),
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
  pi.on("model_select", render);
  pi.on("thinking_level_select", render);
  pi.on("session_info_changed", render);
}
