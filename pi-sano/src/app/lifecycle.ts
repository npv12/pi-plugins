import {
  type ExtensionAPI,
  type ExtensionContext,
  type Theme,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { join } from "node:path";

import {
  type Config,
  TRANSCRIPT_MODES,
  cycle,
  loadConfig,
  saveConfig,
} from "../core/config.ts";
import { Composer } from "./composer.ts";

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
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const getTheme = (): Theme => {
    const active = ctx?.ui.theme ?? lastTheme;
    if (!active) throw new Error("Theme requested before session opened.");
    lastTheme = active;
    return active;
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
  };

  const open = (session: ExtensionContext): void => {
    ctx = session;
    lastTheme = session.ui.theme;

    session.ui.setHeader(() => EMPTY_HEADER);
    session.ui.setEditorComponent(
      (host, editorTheme, keys) =>
        new Composer(host, editorTheme, keys, getTheme)
    );
  };

  const close = (): void => {
    flushSave();
    if (ctx) {
      ctx.ui.setHeader(undefined);
      ctx.ui.setEditorComponent(undefined);
    }
    ctx = undefined;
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
}
