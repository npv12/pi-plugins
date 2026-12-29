import { readFileSync, writeFileSync } from "node:fs";

export const TranscriptMode = {
  Low: "low",
  Medium: "medium",
  Full: "full",
} as const;
export type TranscriptMode =
  (typeof TranscriptMode)[keyof typeof TranscriptMode];

export const TRANSCRIPT_MODES: readonly TranscriptMode[] =
  Object.values(TranscriptMode);

export const Tabs = {
  Overview: "overview",
  Activity: "activity",
  Resources: "resources",
} as const;
export type Tab = (typeof Tabs)[keyof typeof Tabs];

export const TAB_LIST: readonly Tab[] = Object.values(Tabs);

export interface Config {
  mode: TranscriptMode;
  tab: Tab;
  sidebar: boolean;
  sidebarWidth: number;
}

const MIN_SIDEBAR = 40;
const MAX_SIDEBAR = 56;
const MIN_CHAT = 56;
const MIN_TERMINAL_FOR_SIDEBAR = 96;

export const DEFAULT_CONFIG: Config = {
  mode: TranscriptMode.Low,
  tab: Tabs.Overview,
  sidebar: true,
  sidebarWidth: MIN_SIDEBAR,
};

function readSaved(path: string): Partial<Config> | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Partial<Config>;
  } catch {
    return undefined;
  }
}

export function loadConfig(path: string): Config {
  const saved = readSaved(path);
  if (!saved) return { ...DEFAULT_CONFIG };
  return {
    mode: TRANSCRIPT_MODES.find((m) => m === saved.mode) ?? DEFAULT_CONFIG.mode,
    tab: TAB_LIST.find((t) => t === saved.tab) ?? DEFAULT_CONFIG.tab,
    sidebar: saved.sidebar !== false,
    sidebarWidth:
      typeof saved.sidebarWidth === "number" &&
      Number.isFinite(saved.sidebarWidth)
        ? saved.sidebarWidth
        : DEFAULT_CONFIG.sidebarWidth,
  };
}

export function saveConfig(path: string, config: Config): void {
  try {
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  } catch {
    // Losing a display preference is not worth interrupting a session.
  }
}

export function cycle<T>(options: readonly T[], current: T, step = 1): T {
  const index = options.indexOf(current);
  const start = index === -1 ? 0 : index;
  return options[(start + step + options.length) % options.length]!;
}

export function sidebarColumns(config: Config, columns: number): number {
  if (!config.sidebar || columns < MIN_TERMINAL_FOR_SIDEBAR) return 0;
  return Math.min(
    Math.max(MIN_SIDEBAR, Math.round(config.sidebarWidth)),
    MAX_SIDEBAR,
    columns - MIN_CHAT
  );
}
