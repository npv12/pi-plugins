import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth, type Component, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import type { QuietActions } from "./actions.ts";
import { fit, leftRight, paint } from "./render.ts";
import type { UiState } from "./state.ts";

export interface FooterDeps {
	getState(): UiState;
	getTheme(): Theme;
	getBranch(): string | null;
	actions: QuietActions;
}

export class QuietFooter implements Component {
	private width = 80;
	constructor(private readonly deps: FooterDeps) {}

	invalidate(): void {}

	render(width: number): string[] {
		const safeWidth = Math.max(1, Math.floor(width));
		this.width = safeWidth;
		const state = this.deps.getState();
		const theme = this.deps.getTheme();
		const session = state.session;
		const branch = state.git?.branch ?? this.deps.getBranch();
		const changes = state.git?.changed ?? 0;

		const leftParts: string[] = [];
		if (branch) leftParts.push(paint(theme, "muted", `⎇ ${branch}`));
		if (changes > 0) leftParts.push(paint(theme, "success", `±${changes}`));
		if (!branch && !changes && state.gitChecked) leftParts.push(paint(theme, "dim", "no git"));

		const rightParts: string[] = [];
		const model = session.model;
		rightParts.push(paint(theme, model ? "accent" : "dim", model ? model.name || model.id : "no model"));
		const percent = session.contextUsage?.percent;
		rightParts.push(paint(theme, percent !== null && percent !== undefined && percent >= 85 ? "warning" : "muted", `${percent !== null && percent !== undefined ? `${Math.round(percent)}%` : "—"} ctx`));
		if (session.usage.cacheRate !== null) {
			rightParts.push(paint(theme, "success", `${(session.usage.cacheRate * 100).toFixed(0)}% cache`));
		}
		if (safeWidth >= 90) rightParts.push(paint(theme, "dim", state.config.verbosity === "compact" ? "Folded" : state.config.verbosity[0]!.toUpperCase() + state.config.verbosity.slice(1)));

		const content = leftRight(leftParts.join(paint(theme, "dim", " · ")), rightParts.join(paint(theme, "dim", " · ")), safeWidth - 2);
		const line = ` ${content}${" ".repeat(Math.max(0, safeWidth - 1 - visibleWidth(content)))}`;
		return [theme.fg("borderMuted", "─".repeat(safeWidth)), padSafely(line, safeWidth)];
	}

	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (event.type === "click" && event.button === "left" && event.y === 1 && event.x < 26) {
			this.deps.actions.openDiffInspector();
			return { handled: true };
		}
		return undefined;
	}
}

function padSafely(text: string, width: number): string {
	const clipped = fit(text, width);
	return clipped + " ".repeat(Math.max(0, width - visibleWidth(clipped)));
}
