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
  awake: "\uF0F4",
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
  /** The computer is kept awake. Undefined when that cannot be switched. */
  awake?: boolean;
  sidebarVisible: boolean;
  changedFiles?: number;
}

export interface FooterOptions {
  getTheme: () => Theme;
  getState: () => FooterState;
  footerData: ReadonlyFooterDataProvider;
  onBranchChange: () => void;
  onCycleMode: () => void;
  onToggleAwake: () => void;
  onToggleSidebar: () => void;
}

/** Something in the footer to click. */
interface Control {
  text: string;
  onPress: () => void;
}

export class Footer implements Component {
  private readonly getTheme: () => Theme;
  private readonly getState: () => FooterState;
  private readonly footerData: ReadonlyFooterDataProvider;
  private readonly options: FooterOptions;
  private readonly unsubBranch: () => void;
  /** Where each control was drawn. */
  private spots: Array<{ start: number; end: number; onPress: () => void }> =
    [];

  constructor(options: FooterOptions) {
    this.getTheme = options.getTheme;
    this.getState = options.getState;
    this.footerData = options.footerData;
    this.options = options;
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

    const { onCycleMode, onToggleAwake, onToggleSidebar } = this.options;
    const toggle = (icon: string, on: boolean) =>
      theme.fg(on ? Fg.Accent : Fg.Muted, icon);
    const controls: Control[] = [
      { text: item(ICONS.mode, state.mode), onPress: onCycleMode },
      ...(state.awake === undefined
        ? []
        : [
            {
              text: toggle(ICONS.awake, state.awake),
              onPress: onToggleAwake,
            },
          ]),
      {
        text: toggle(ICONS.sidebar, state.sidebarVisible),
        onPress: onToggleSidebar,
      },
    ];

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
      ...controls.map(({ text }) => text),
    ];

    const side = " ".repeat(COMPOSER_SIDE);
    const room = Math.max(0, width - COMPOSER_SIDE * 2);
    while (
      facts.length > controls.length &&
      visibleWidth(branch + GAP + facts.join(GAP)) > room
    ) {
      facts.shift();
    }

    let end = width - COMPOSER_SIDE;
    this.spots = controls.reverse().map(({ text, onPress }) => {
      const spot = { start: end - visibleWidth(text), end, onPress };
      end = spot.start - GAP.length;
      return spot;
    });

    return [side + spread(branch, GAP + facts.join(GAP), room) + side];
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (!isLeftClick(event)) return undefined;
    // An icon is one cell, so the cell on each side of it counts too.
    const spot = this.spots.find(
      ({ start, end }) => event.x >= start - 1 && event.x <= end
    );
    spot?.onPress();
    return spot && { handled: true };
  }
}
