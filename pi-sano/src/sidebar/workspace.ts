import {
  HStack,
  Spacer,
  type StackEntry,
  type TUI,
} from "@earendil-works/pi-tui";

import type { App } from "../app/app.ts";
import { type Tab, sidebarColumns } from "../core/config.ts";
import { type WrappedLayout, wrapLayout } from "../host/pi-internals.ts";
import { Grip, MouseEventType, TabGroup } from "../kit/index.ts";
import { sidebarTabs } from "./tabs.ts";

export interface Workspace extends WrappedLayout {
  /** Takes the keyboard. */
  tabs: TabGroup<Tab>;
}

export interface WorkspaceOptions {
  app: App;
  onSelectTab: (tab: Tab) => void;
  onResize: (columns: number) => void;
  /** The keyboard should go back to the text box. */
  onExit: () => void;
  /** Ctrl+C while the sidebar has focus. */
  onQuit?: () => void;
}

/** Places Pi's chat beside the docked sidebar. Returns undefined outside fullscreen. */
export function mountWorkspace(
  tui: TUI,
  options: WorkspaceOptions
): Workspace | undefined {
  const { app } = options;
  const tabs = new TabGroup(app.getTheme, {
    tabs: sidebarTabs(app),
    getActive: () => app.config.tab,
    onSelect: options.onSelectTab,
    onExit: options.onExit,
    onQuit: options.onQuit,
    getHeight: () => tui.terminal.rows,
  });

  const panel = new HStack([
    {
      component: new Grip(app.getTheme, {
        getHeight: () => tui.terminal.rows,
        onDrag: (column) => options.onResize(tui.terminal.columns - column),
      }),
      basis: 1,
      shrink: 0,
    },
    { component: tabs, basis: 0, grow: 1 },
  ]);

  const docked: StackEntry = {
    component: panel,
    shrink: 0,
    // Pi asks this before it measures, on the entry itself, so the width can be set here.
    visible({ width }) {
      this.basis = sidebarColumns(app.config, width);
      if (this.basis <= 0 && tabs.focused) options.onExit();
      return this.basis > 0;
    },
  };

  const layout = wrapLayout(tui, (chat) => {
    const root = new HStack([
      { component: new Spacer(0), basis: 1, shrink: 0 },
      { component: chat, basis: 0, grow: 1, minSize: 1 },
      { component: new Spacer(0), basis: 1, shrink: 0 },
      docked,
    ]);
    // Moves that nothing below handled: the mouse is no longer over a sidebar button.
    root.handleMouse = ({ type }) => {
      if (type === MouseEventType.Move && tabs.leave()) tui.requestRender();
      return undefined;
    };
    return root;
  });
  return layout && { ...layout, tabs };
}
