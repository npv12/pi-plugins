import type {
  ReadonlyFooterDataProvider,
  Theme,
  ThemeColor,
} from "@earendil-works/pi-coding-agent";
import {
  type Component,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { basename } from "node:path";

import type { TranscriptMode } from "../core/config.ts";
import { Fg, isLeftClick, spread } from "../kit/index.ts";
import { COMPOSER_SIDE } from "./composer.ts";

const GAP = "   ";

const ICONS = {
  branch: "\uF418",
  folder: "\uF114",
  model: "\uF4BC",
  thinking: "\uF0EB",
  mode: "\uF06E",
  sidebar: "\uEBF4",
} as const;

/** Themes have no color for folders; this one is blue in ours. */
const FOLDER_COLOR: ThemeColor = "syntaxFunction";

/** The bulb warms up with the level. */
const THINKING_COLOR: Record<string, ThemeColor> = {
  off: "thinkingOff",
  minimal: "thinkingMinimal",
  low: "thinkingLow",
  medium: "thinkingMedium",
  high: "thinkingHigh",
  xhigh: "thinkingXhigh",
  max: "thinkingMax",
};

export interface FooterState {
  cwd: string;
  modelName?: string;
  reasoning: boolean;
  thinkingLevel: string;
  mode: TranscriptMode;
  sidebarVisible: boolean;
  changedFiles?: number;
}

export interface FooterOptions {
  getTheme: () => Theme;
  getState: () => FooterState;
  footerData: ReadonlyFooterDataProvider;
  onBranchChange: () => void;
  onCycleMode: () => void;
  onToggleSidebar: () => void;
}

export class Footer implements Component {
  private readonly getTheme: () => Theme;
  private readonly getState: () => FooterState;
  private readonly footerData: ReadonlyFooterDataProvider;
  private readonly onCycleMode: () => void;
  private readonly onToggleSidebar: () => void;
  private readonly unsubBranch: () => void;
  private modeRange?: { start: number; end: number };
  private sidebarStart = 0;

  constructor(options: FooterOptions) {
    this.getTheme = options.getTheme;
    this.getState = options.getState;
    this.footerData = options.footerData;
    this.onCycleMode = options.onCycleMode;
    this.onToggleSidebar = options.onToggleSidebar;
    this.unsubBranch = options.footerData.onBranchChange(
      options.onBranchChange
    );
  }

  invalidate(): void {}

  dispose(): void {
    this.unsubBranch();
  }

  render(width: number): readonly string[] {
    const theme = this.getTheme();
    const state = this.getState();
    const item = (icon: string, text: string, color: ThemeColor = Fg.Muted) =>
      `${theme.fg(color, icon)}  ${theme.fg(Fg.Muted, text)}`;

    const branchName = this.footerData.getGitBranch();
    const changed = state.changedFiles
      ? ` ${theme.fg(Fg.Success, `+${state.changedFiles}`)}`
      : "";
    const branch = branchName
      ? `${theme.fg(Fg.Accent, ICONS.branch)}  ${theme.fg(Fg.Text, branchName)}${changed}`
      : "";

    const modeItem = item(ICONS.mode, state.mode);
    const sidebarItem = theme.fg(
      state.sidebarVisible ? Fg.Accent : Fg.Muted,
      ICONS.sidebar
    );

    const facts = [
      item(ICONS.folder, basename(state.cwd), FOLDER_COLOR),
      ...(state.sidebarVisible
        ? []
        : [item(ICONS.model, state.modelName ?? "no model")]),
      ...(state.reasoning
        ? [
            item(
              ICONS.thinking,
              state.thinkingLevel,
              THINKING_COLOR[state.thinkingLevel]
            ),
          ]
        : []),
      modeItem,
      sidebarItem,
    ];

    const side = " ".repeat(COMPOSER_SIDE);
    const room = Math.max(0, width - COMPOSER_SIDE * 2);
    while (
      facts.length > 2 &&
      visibleWidth(branch + GAP + facts.join(GAP)) > room
    ) {
      facts.shift();
    }

    const sidebarWidth = visibleWidth(sidebarItem);
    const modeWidth = visibleWidth(modeItem);
    const rightEnd = width - COMPOSER_SIDE;
    this.sidebarStart = rightEnd - sidebarWidth;
    const modeEnd = this.sidebarStart - GAP.length;
    this.modeRange = { start: modeEnd - modeWidth, end: modeEnd };

    return [side + spread(branch, GAP + facts.join(GAP), room) + side];
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (!isLeftClick(event)) return undefined;
    if (event.x >= this.sidebarStart && event.x < event.width - COMPOSER_SIDE) {
      this.onToggleSidebar();
      return { handled: true };
    }
    if (
      this.modeRange &&
      event.x >= this.modeRange.start &&
      event.x < this.modeRange.end
    ) {
      this.onCycleMode();
      return { handled: true };
    }
    return undefined;
  }
}
