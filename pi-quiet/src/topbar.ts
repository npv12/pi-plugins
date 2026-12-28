import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth, type Component, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import type { QuietActions } from "./actions.ts";
import { sidebarWidthFor } from "./metrics.ts";
import { fit, leftRight, paint, statusDot } from "./render.ts";
import { shortPath, safeBasename } from "./tool-summary.ts";
import type { UiState } from "./state.ts";

export interface TopBarDeps {
	getState(): UiState;
	getTheme(): Theme;
	getCwd(): string;
	actions: QuietActions;
}

export class QuietTopBar implements Component {
	private width = 80;
	constructor(private readonly deps: TopBarDeps) {}

	invalidate(): void {}

	render(width: number): string[] {
		const safeWidth = Math.max(1, Math.floor(width));
		this.width = safeWidth;
		const { state, theme } = this.snapshot();
		const cwd = this.deps.getCwd();
		const project = safeBasename(cwd) || "~";
		const path = shortPath(cwd);
		const branch = state.git?.branch;
		const changes = state.git?.changed ?? 0;
		const working = state.session.working;
		const verbosity = state.config.verbosity;

		const left = `${paint(theme, "accent", "π")} ${theme.bold(paint(theme, "text", project))}${safeWidth > 46 ? `  ${paint(theme, "dim", path)}` : ""}`;
		const rightParts: string[] = [];
		if (branch) rightParts.push(paint(theme, "muted", `⎇ ${branch}${changes ? ` ±${changes}` : ""}`));
		rightParts.push(`${statusDot(theme, working)} ${paint(theme, working ? "warning" : "success", working ? "Working" : "Ready")}`);
		if (safeWidth >= 72) rightParts.push(paint(theme, "dim", verbosity[0]!.toUpperCase() + verbosity.slice(1)));
		const sidebarShown = sidebarWidthFor(safeWidth, state.config.sidebarVisible, state.config.sidebarWidthPercent) > 0;
		const toggleLabel = sidebarShown ? "▥" : "▢";
		const right = `${rightParts.join(paint(theme, "dim", " · "))} ${paint(theme, state.sidebarFocused ? "accent" : "muted", toggleLabel)}`;

		const header = `${leftRight(left, right, safeWidth - 2)}`;
		const padded = ` ${header}${" ".repeat(Math.max(0, safeWidth - 1 - visibleWidth(header)))}`;
		const rule = theme.fg("borderMuted", "─".repeat(safeWidth));
		return [padToSafely(padded, safeWidth), rule];
	}

	private snapshot(): { state: UiState; theme: Theme } {
		return { state: this.deps.getState(), theme: this.deps.getTheme() };
	}

	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (event.type !== "click" || event.button !== "left" || event.y !== 0) return undefined;
		if (event.x >= this.width - 4) {
			this.deps.actions.toggleSidebar();
			return { handled: true };
		}
		return undefined;
	}
}

function padToSafely(text: string, width: number): string {
	const clipped = fit(text, width);
	return clipped + " ".repeat(Math.max(0, width - visibleWidth(clipped)));
}

