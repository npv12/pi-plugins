import { HStack, VStack, isViewportTUI, type Component, type TUI, type ViewportTUI } from "@earendil-works/pi-tui";
import type { StackEntry } from "@earendil-works/pi-tui";
import { SIDEBAR_MIN_COLUMNS } from "./metrics.ts";

export const TOP_CHROME_ROWS = 2;

type LayoutHost = ViewportTUI & { layoutRoot?: Component };

/**
 * Horizontal split that keeps the main chat/dock column flexible and docks a
 * fixed-width sidebar. The `visible` predicate hides the sidebar on narrow
 * terminals and updates its basis before allocation.
 */
export class SidebarSplit extends HStack {
	constructor(chat: Component, sidebar: Component, getWidth: (totalColumns: number, totalRows: number) => number) {
		let sidebarEntry: StackEntry | undefined;
		super([
			{ component: chat, basis: 0, grow: 1, shrink: 1, minSize: 1 },
			{
				component: sidebar,
				basis: SIDEBAR_MIN_COLUMNS,
				grow: 0,
				shrink: 0,
				minSize: 0,
				visible: (viewport) => {
					const width = getWidth(viewport.width, viewport.height);
					if (sidebarEntry) {
						sidebarEntry.basis = Math.max(0, width);
						sidebarEntry.minSize = 0;
					}
					return width > 0;
				},
			},
		]);
		sidebarEntry = this.entries[1];
	}
}

export interface WorkspaceHandle {
	root: VStack;
	split: SidebarSplit;
	dispose(): void;
}

/**
 * Wraps Pi's fullscreen layout root with the Quiet top bar and right sidebar.
 * Users with a non-fullscreen TUI get no wrapper; the extension still owns
 * safe public surfaces like the footer/editor/tool renderers there.
 */
export function installWorkspace(tui: TUI, topbar: Component, sidebar: Component, getSidebarWidth: (totalColumns: number, totalRows: number) => number): WorkspaceHandle | undefined {
	if (!isViewportTUI(tui)) return undefined;
	const host = tui as LayoutHost;
	const original = host.layoutRoot;
	if (!original) return undefined;
	const split = new SidebarSplit(original, sidebar, getSidebarWidth);
	const root = new VStack([
		{ component: topbar, basis: TOP_CHROME_ROWS, grow: 0, shrink: 0, minSize: TOP_CHROME_ROWS },
		{ component: split, basis: 0, grow: 1, shrink: 1, minSize: 1 },
	]);
	host.setLayoutRoot(root);
	return {
		root,
		split,
		dispose() {
			if (host.layoutRoot === root) host.setLayoutRoot(original);
		},
	};
}

export function currentLayoutRoot(tui: TUI | undefined): Component | undefined {
	if (!tui || !isViewportTUI(tui)) return undefined;
	return (tui as LayoutHost).layoutRoot;
}
