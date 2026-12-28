import { CustomEditor, type KeybindingsManager, type Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type EditorTheme, type TUI } from "@earendil-works/pi-tui";
import { leftRight, paint } from "./render.ts";
import type { UiState } from "./state.ts";

const TOP_MARK = "\u0000PI_QUIET_TOP\u0000";
const BOTTOM_MARK = "\u0000PI_QUIET_BOTTOM\u0000";

export interface EditorDeps {
	getState(): UiState;
	getTheme(): Theme;
}

function verbosityLabel(verbosity: UiState["config"]["verbosity"]): string {
	return verbosity === "compact" ? "Folded" : verbosity[0]!.toUpperCase() + verbosity.slice(1);
}

export class QuietEditor extends CustomEditor {
	constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager, private readonly deps: EditorDeps) {
		super(tui, theme, keybindings, { paddingX: 2 });
		this.borderColor = (text: string) => this.deps.getTheme().fg("borderMuted", text);
	}

	protected override renderTopBorder(width: number, _hiddenLineCount: number): string {
		return `${TOP_MARK}${this.borderColor("─".repeat(Math.max(0, width)))}`;
	}

	protected override renderBottomBorder(width: number, _hiddenLineCount: number): string {
		return `${BOTTOM_MARK}${this.borderColor("─".repeat(Math.max(0, width)))}`;
	}

	override render(width: number): string[] {
		if (width < 8) return super.render(width);
		const inner = width - 2;
		const raw = super.render(inner);
		const theme = this.deps.getTheme();
		const state = this.deps.getState();
		const out: string[] = [];
		let inBody = false;
		let firstBody = true;
		let bottomSeen = false;

		for (const line of raw) {
			if (line.includes(TOP_MARK)) {
				const dashes = line.replace(TOP_MARK, "");
				out.push(`${this.borderColor("╭")}${dashes}${this.borderColor("╮")}`);
				inBody = true;
				continue;
			}
			if (line.includes(BOTTOM_MARK)) {
				out.push(this.metaLine(inner, state, theme));
				const dashes = line.replace(BOTTOM_MARK, "");
				out.push(`${this.borderColor("╰")}${dashes}${this.borderColor("╯")}`);
				inBody = false;
				bottomSeen = true;
				continue;
			}
			if (inBody) {
				let content = line;
				if (firstBody) {
					if (content.startsWith("  ")) {
						content = `${paint(theme, "accent", "›")} ${content.slice(2)}`;
					} else {
						content = `${paint(theme, "accent", "›")} ${fit(content, Math.max(0, inner - 2))}`;
					}
					firstBody = false;
				}
				out.push(`${this.borderColor("│")}${padVisible(content, inner)}${this.borderColor("│")}`);
			} else if (bottomSeen) {
				out.push(` ${padVisible(line, inner)} `);
			} else {
				out.push(line);
			}
		}
		return out;
	}

	private metaLine(inner: number, state: UiState, theme: Theme): string {
		const model = state.session.model;
		const left = `${model ? model.name || model.id : "no model"} · ${state.session.thinkingLevel ?? "—"}`;
		const right = `${verbosityLabel(state.config.verbosity)} · /quiet`;
		const width = Math.max(0, inner - 4);
		const body = width > 4 ? leftRight(paint(theme, "dim", left), paint(theme, "dim", right), width) : "";
		const content = padVisible(`  ${body}  `, inner);
		return `${this.borderColor("│")}${content}${this.borderColor("│")}`;
	}
}

function fit(text: string, width: number): string {
	return truncateToWidth(text, Math.max(0, width), "…");
}

function padVisible(text: string, width: number): string {
	const clipped = fit(text, width);
	return clipped + " ".repeat(Math.max(0, width - visibleWidth(clipped)));
}
