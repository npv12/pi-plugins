import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	matchesKey,
	visibleWidth,
	type Component,
	type TuiMouseEvent,
	type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import type { QuietActions } from "./actions.ts";
import { formatDuration, formatPercent, formatRate, formatTokens, type Verbosity } from "./metrics.ts";
import { fit, leftRight, meter, padTo, paint, sectionHeading, statusDot, type Tone } from "./render.ts";
import { cycleTab, type SidebarTab, type UiState } from "./state.ts";
import { displayToolName, shortPath, toolLabel } from "./tool-summary.ts";
import { TOP_CHROME_ROWS } from "./workspace.ts";

export interface SidebarDeps {
	getState(): UiState;
	getTheme(): Theme;
	actions: QuietActions;
	getTerminalColumns(): number;
	getTerminalRows(): number;
	getCwd(): string;
}

type PanelRow =
	| { kind: "gap" }
	| { kind: "section"; title: string }
	| { kind: "text"; text: string; tone?: Tone }
	| {
			kind: "item";
			label: string;
			value?: string;
			sub?: string;
			meterRatio?: number | null;
			tone?: Tone;
			valueTone?: Tone;
			navIndex?: number;
			action?: () => void;
	  }
	| {
			kind: "segmented";
			label: string;
			options: Array<{ id: Verbosity; label: string; selected: boolean; action: () => void }>;
			navIndex?: number;
			action?: () => void;
	  };

interface HitRegion {
	y: number;
	x0: number;
	x1: number;
	action: () => void;
	navIndex?: number;
}

const VERBOSITY_OPTIONS: Array<{ id: Verbosity; label: string }> = [
	{ id: "quiet", label: "Quiet" },
	{ id: "compact", label: "Folded" },
	{ id: "full", label: "Full" },
];

export class QuietSidebar implements Component {
	private hits: HitRegion[] = [];
	private navActions: Array<() => void> = [];
	private navCount = 0;
	private bodyStart = 2;
	private bodyHeight = 0;
	private bodyRows = 0;
	private tabHits: Array<{ x0: number; x1: number; tab: SidebarTab }> = [];
	private closeHit: { x0: number; x1: number } | undefined;
	private lastWidth = 0;

	constructor(private readonly deps: SidebarDeps) {}

	invalidate(): void {
		this.hits = [];
	}

	render(width: number): string[] {
		const safeWidth = Math.max(1, Math.floor(width));
		this.lastWidth = safeWidth;
		this.hits = [];
		this.tabHits = [];
		this.closeHit = undefined;
		this.navActions = [];
		const state = this.deps.getState();
		const theme = this.deps.getTheme();
		const height = Math.max(0, Math.floor(this.deps.getTerminalRows()) - TOP_CHROME_ROWS);
		const inner = Math.max(1, safeWidth - 3);
		const lines: string[] = [];
		const push = (body: string, options?: { bg?: "panel" | "selected"; navIndex?: number; hit?: { x0: number; x1: number; action: () => void; navIndex?: number } }) => {
			const y = lines.length;
			const bodyFitted = padTo(body, inner);
			const raw = `${theme.fg("borderMuted", "│")} ${bodyFitted} `;
			lines.push(theme.bg(options?.bg === "selected" ? "selectedBg" : "customMessageBg", raw));
			if (options?.hit) {
				this.hits.push({
					y,
					x0: options.hit.x0,
					x1: options.hit.x1,
					action: options.hit.action,
					navIndex: options.navIndex,
				});
			}
		};

		// Fixed header.
		const heading = `${sectionHeading(theme, "Session inspector")}`;
		const closeText = theme.fg("muted", "×");
		const header = leftRight(heading, closeText, inner);
		push(header);
		this.closeHit = { x0: Math.max(0, safeWidth - 4), x1: safeWidth };
		this.hits.push({ y: 0, x0: this.closeHit.x0, x1: this.closeHit.x1, action: () => this.deps.actions.toggleSidebar() });

		// Tabs.
		const tabStart = 3;
		const tabs: SidebarTab[] = ["overview", "activity", "resources"];
		const tabLabels: Record<SidebarTab, string> = { overview: "Overview", activity: "Activity", resources: "Resources" };
		let cursor = tabStart;
		let tabsBody = "";
		for (const tab of tabs) {
			if (tabsBody) {
				tabsBody += "  ";
				cursor += 2;
			}
			const label = tabLabels[tab];
			const selected = state.config.sidebarTab === tab;
			const styled = selected ? theme.underline(theme.bold(theme.fg("accent", label))) : theme.fg("muted", label);
			tabsBody += styled;
			const labelWidth = visibleWidth(label);
			this.tabHits.push({ x0: cursor, x1: cursor + labelWidth, tab });
			cursor += labelWidth;
		}
		const tabsLine = ` ${tabsBody}`;
		push(tabsLine);

		// Footer of sidebar is always at bottom, if there is room.
		const footerY = Math.max(2, height - 1);
		const rows = this.buildRows(state, theme, inner);
		this.bodyRows = rows.length;
		this.bodyStart = 2;
		this.bodyHeight = Math.max(0, footerY - this.bodyStart);

		// Clamp scroll and selection.
		const maxScroll = Math.max(0, this.bodyRows - this.bodyHeight);
		if (state.sidebarScroll > maxScroll) state.sidebarScroll = maxScroll;
		if (state.sidebarScroll < 0) state.sidebarScroll = 0;
		if (this.navCount === 0) state.sidebarSelected = 0;
		else state.sidebarSelected = Math.max(0, Math.min(this.navCount - 1, state.sidebarSelected));
		this.ensureSelectedVisible(state);

		for (let i = 0; i < this.bodyHeight; i++) {
			const row = rows[state.sidebarScroll + i];
			const line = row ? this.renderRow(row, state, theme, inner, safeWidth) : "";
			push(line, {
				bg: row?.kind !== undefined && "navIndex" in row && row.navIndex === state.sidebarSelected && state.sidebarFocused ? "selected" : "panel",
				navIndex: row && "navIndex" in row ? row.navIndex : undefined,
				hit: row && "navIndex" in row && row.navIndex !== undefined
					? { x0: 0, x1: safeWidth, action: () => this.activateNav(row.navIndex!), navIndex: row.navIndex }
					: undefined,
			});
		}

		// Fill remaining rows before fixed footer if terminal is tiny.
		while (lines.length < footerY) push("");
		if (height > 2) {
			const status = `${statusDot(theme, state.session.working)} ${theme.fg(state.session.working ? "warning" : "muted", state.session.working ? "Working" : "Ready")}`;
			const hint = theme.fg("dim", state.sidebarFocused ? "Esc back" : "^⇧I focus");
			push(leftRight(status, hint, inner));
		}
		return lines.slice(0, Math.max(0, height));
	}

	private ensureSelectedVisible(state: UiState): void {
		const selected = state.sidebarSelected;
		let y = -1;
		for (const row of this.collectNavRows()) {
			if (row.navIndex === selected) {
				y = row.y;
				break;
			}
		}
		if (y < 0 || this.bodyHeight <= 0) return;
		if (y < state.sidebarScroll) state.sidebarScroll = y;
		else if (y >= state.sidebarScroll + this.bodyHeight) state.sidebarScroll = y - this.bodyHeight + 1;
	}

	private navYCache: Array<{ navIndex: number; y: number }> = [];

	private collectNavRows(): Array<{ navIndex: number; y: number }> {
		return this.navYCache;
	}

	private buildRows(state: UiState, theme: Theme, inner: number): PanelRow[] {
		this.navYCache = [];
		const rows: PanelRow[] = [];
		let navIndex = 0;
		const add = (row: PanelRow): PanelRow => {
			if (row.kind === "item" && row.action) {
				row.navIndex = navIndex++;
				this.navActions[row.navIndex] = row.action;
				this.navYCache.push({ navIndex: row.navIndex, y: rows.length });
			} else if (row.kind === "segmented") {
				row.navIndex = navIndex++;
				this.navActions[row.navIndex] = row.action ?? (() => {});
				this.navYCache.push({ navIndex: row.navIndex, y: rows.length });
			}
			rows.push(row);
			if (row.kind === "item" && row.sub) {
				rows.push({ kind: "text", text: row.sub, tone: "dim" });
			}
			if (row.kind === "item" && row.meterRatio !== undefined) {
				rows.push({ kind: "text", text: meter(theme, row.meterRatio, Math.max(4, inner - 2)), tone: "muted" });
			}
			return row;
		};
		const gap = () => add({ kind: "gap" });
		const section = (title: string) => add({ kind: "section", title });
		const item = (row: Omit<Extract<PanelRow, { kind: "item" }>, "kind">) => add({ kind: "item", ...row });
		const segmented = (label: string, current: Verbosity, actions: QuietActions) =>
			add({
				kind: "segmented",
				label,
				options: VERBOSITY_OPTIONS.map((option) => ({
					...option,
					selected: option.id === current,
					action: () => actions.setVerbosity(option.id),
				})),
				action: () => actions.cycleVerbosity(),
			});

		const session = state.session;
		const model = session.model;
		const context = session.contextUsage;
		const percent = context?.percent;
		const ratio = percent === null || percent === undefined ? null : percent / 100;

		if (state.config.sidebarTab === "overview") {
			section("Model");
			item({
				label: "Model",
				value: model ? model.name || model.id : "—",
				sub: model ? `${model.providerName} · ${formatTokens(model.contextWindow)} ctx` : "no active model",
				valueTone: model ? "accent" : "dim",
				action: () => this.deps.actions.openModelPicker(),
			});
			const thinking = session.thinkingLevel ?? "—";
			const supportsThinking = (session.supportedThinking?.length ?? 0) > 1;
			item({
				label: "Thinking",
				value: supportsThinking ? thinking : "not supported",
				valueTone: supportsThinking ? "accent" : "dim",
				action: supportsThinking ? () => this.deps.actions.openThinkingPicker() : undefined,
			});
			gap();
			section("Context");
			item({
				label: "Context window",
				value: percent !== null && percent !== undefined ? `${Math.round(percent)}%` : "—",
				sub: `${formatTokens(context?.tokens)} / ${formatTokens(context?.contextWindow ?? model?.contextWindow)} tokens`,
				meterRatio: ratio,
				valueTone: ratio !== null && ratio >= 0.85 ? "warning" : "accent",
				action: () => this.deps.actions.openContextDetails(),
			});
			item({
				label: "Cache hit",
				value: session.usage.cacheRate !== null ? formatPercent(session.usage.cacheRate, 1) : "—",
				valueTone: session.usage.cacheRate !== null ? "success" : "dim",
				action: () => this.deps.actions.openContextDetails(),
			});
			const rate = session.usage.lastRate ?? session.usage.avgRate;
			item({
				label: "Throughput",
				value: formatRate(rate),
				valueTone: rate ? "text" : "dim",
				action: () => this.deps.actions.openContextDetails(),
			});
			item({
				label: "Compact context",
				value: session.compactions ? `${session.compactions} done` : "model call",
				valueTone: "warning",
				action: () => this.deps.actions.compactContext(),
			});
			gap();
			section("Workspace");
			const git = state.git;
			item({
				label: "Git",
				value: git?.branch ?? (state.gitChecked ? "no repository" : "checking…"),
				sub: git && git.changed > 0 ? `${git.changed} changed · +${git.additions} -${git.deletions}` : undefined,
				valueTone: git ? "accent" : "dim",
				action: () => this.deps.actions.openDiffInspector(),
			});
			if (state.resources.instructions.length > 0) {
				item({
					label: "Instructions",
					value: state.resources.instructions.length === 1 ? state.resources.instructions[0]! : `${state.resources.instructions.length} files`,
					valueTone: "muted",
					action: () => this.deps.actions.setSidebarTab("resources"),
				});
			}
			gap();
			section("Output");
			segmented("Verbosity", state.config.verbosity, this.deps.actions);
		} else if (state.config.sidebarTab === "activity") {
			section("Current run");
			item({
				label: "Status",
				value: session.working ? "Working" : "Ready",
				valueTone: session.working ? "warning" : "success",
				sub: session.lastTurnMs !== undefined ? `last turn ${formatDuration(session.lastTurnMs)}` : undefined,
			});
			const runStart = session.runStartedAt ?? 0;
			const currentCalls = state.toolCalls.filter((call) => call.startedAt >= runStart).length;
			item({
				label: "Tool calls",
				value: `${currentCalls} this run · ${state.toolCalls.length} recent`,
				valueTone: "muted",
			});
			item({
				label: "Pending queue",
				value: session.pendingMessages ? "queued" : "empty",
				valueTone: session.pendingMessages ? "warning" : "dim",
			});
			item({
				label: "Conversation tree",
				value: `${session.branchCount} entries · ${session.leafId ? session.leafId.slice(0, 8) : "—"}`,
				sub: "Use /tree, /fork, /clone when idle",
				valueTone: "muted",
			});
			if (session.lastError) {
				item({ label: "Last error", value: session.lastError, valueTone: "error" });
			}
			gap();
			section("Tool activity");
			const recent = state.toolCalls.slice(-14).reverse();
			if (recent.length === 0) {
				add({ kind: "text", text: "No tool calls in this session yet.", tone: "dim" });
			} else {
				for (const call of recent) {
					const glyph = call.isPartial ? "◌" : call.isError ? "✗" : "✓";
					const glyphTone: Tone = call.isPartial ? "warning" : call.isError ? "error" : "success";
					const duration = call.isPartial ? "running" : formatDuration(call.durationMs);
					const summary = call.isPartial ? call.argsSummary : call.resultSummary ?? call.argsSummary;
					item({
						label: `${glyph} ${displayToolName(call.name)}`,
						value: duration,
						sub: `${call.argsSummary}${summary && summary !== call.argsSummary ? ` → ${summary}` : ""}`,
						valueTone: call.isPartial ? "warning" : "muted",
						action: () => this.deps.actions.openToolDetails(call.id),
					});
					void glyphTone;
				}
			}
		} else {
			section("Resources");
			const activeTools = state.resources.tools.filter((tool) => tool.active).length;
			item({
				label: "Tools",
				value: `${activeTools} active / ${state.resources.tools.length}`,
				valueTone: activeTools ? "accent" : "dim",
				action: () => this.deps.actions.openToolsPicker(),
			});
			item({
				label: "Skills",
				value: `${state.resources.skills.length} available`,
				valueTone: state.resources.skills.length ? "accent" : "dim",
				action: () => this.deps.actions.openSkillsPicker(),
			});
			item({
				label: "Prompts",
				value: `${state.resources.prompts.length}`,
				valueTone: state.resources.prompts.length ? "muted" : "dim",
			});
			item({
				label: "MCP",
				value: `${state.resources.mcp.length} registered`,
				sub: state.resources.mcp.length ? "Configured servers; connection state is shown in /mcp" : "No MCP servers configured",
				valueTone: state.resources.mcp.length ? "muted" : "dim",
			});
			item({
				label: "Instructions",
				value: state.resources.instructions.length ? state.resources.instructions.join(", ") : "none",
				valueTone: state.resources.instructions.length ? "muted" : "dim",
			});
			gap();
			section("Session");
			item({ label: "Model", value: model ? model.name || model.id : "—", valueTone: "muted" });
			item({ label: "Branch", value: state.git?.branch ?? "—", valueTone: "muted" });
			item({
				label: "CWD",
				value: shortPath(this.deps.getCwd()),
				valueTone: "muted",
			});
		}

		this.navCount = navIndex;
		return rows;
	}

	private renderRow(row: PanelRow, state: UiState, theme: Theme, inner: number, fullWidth: number): string {
		if (row.kind === "gap") return "";
		if (row.kind === "section") return sectionHeading(theme, row.title);
		if (row.kind === "text") return paint(theme, row.tone ?? "muted", row.text);
		if (row.kind === "item") {
			const selected = row.navIndex !== undefined && row.navIndex === state.sidebarSelected && state.sidebarFocused;
			const marker = selected ? theme.fg("accent", "▸") : " ";
			const label = paint(theme, selected ? "accent" : row.tone ?? "text", selected ? theme.bold(row.label) : row.label);
			const value = row.value ?? "";
			const chevron = row.action ? theme.fg("dim", "›") : " ";
			const left = `${marker} ${label}`;
			const right = `${paint(theme, row.valueTone ?? "muted", value)} ${chevron}`;
			const line = leftRight(left, right, inner);
			void fullWidth;
			return line;
		}
		if (row.kind === "segmented") {
			const selected = row.navIndex !== undefined && row.navIndex === state.sidebarSelected && state.sidebarFocused;
			const marker = selected ? theme.fg("accent", "▸") : " ";
			let line = `${marker} ${paint(theme, "muted", row.label)}`;
			for (const option of row.options) {
				const text = option.selected ? theme.bold(theme.fg("accent", option.label)) : theme.fg("dim", option.label);
				line += ` ${text}`;
			}
			return padTo(line, inner);
		}
		return "";
	}

	private activateNav(index: number): void {
		const action = this.navActions[index];
		if (!action) return;
		this.deps.getState().sidebarSelected = index;
		this.deps.actions.focusSidebar();
		action();
	}

	handleInput(data: string): void {
		const state = this.deps.getState();
		if (matchesKey(data, "escape")) {
			this.deps.actions.blurSidebar();
			return;
		}
		if (matchesKey(data, "ctrl+shift+i")) {
			this.deps.actions.toggleSidebar();
			return;
		}
		if (matchesKey(data, "ctrl+shift+v")) {
			this.deps.actions.cycleVerbosity();
			return;
		}
		if (matchesKey(data, "up") || matchesKey(data, "ctrl+p")) {
			state.sidebarSelected = Math.max(0, state.sidebarSelected - 1);
			this.deps.actions.changed();
			return;
		}
		if (matchesKey(data, "down") || matchesKey(data, "ctrl+n")) {
			state.sidebarSelected = Math.min(Math.max(0, this.navCount - 1), state.sidebarSelected + 1);
			this.deps.actions.changed();
			return;
		}
		if (matchesKey(data, "left") || matchesKey(data, "shift+tab")) {
			this.deps.actions.setSidebarTab(cycleTab(state.config.sidebarTab, -1));
			return;
		}
		if (matchesKey(data, "right") || matchesKey(data, "tab")) {
			this.deps.actions.setSidebarTab(cycleTab(state.config.sidebarTab, 1));
			return;
		}
		if (matchesKey(data, "enter") || matchesKey(data, "return")) {
			this.activateNav(state.sidebarSelected);
			return;
		}
		if (matchesKey(data, "pageUp")) {
			state.sidebarScroll = Math.max(0, state.sidebarScroll - Math.max(1, this.bodyHeight - 1));
			this.deps.actions.changed();
			return;
		}
		if (matchesKey(data, "pageDown")) {
			state.sidebarScroll = Math.min(Math.max(0, this.bodyRows - this.bodyHeight), state.sidebarScroll + Math.max(1, this.bodyHeight - 1));
			this.deps.actions.changed();
			return;
		}
	}

	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (event.type === "wheel") {
			const state = this.deps.getState();
			const maxScroll = Math.max(0, this.bodyRows - this.bodyHeight);
			const next = Math.max(0, Math.min(maxScroll, state.sidebarScroll - (event.wheelDelta ?? 0)));
			if (next === state.sidebarScroll) return { handled: true };
			state.sidebarScroll = next;
			this.deps.actions.changed();
			return { handled: true };
		}
		if (event.type !== "click" || event.button !== "left") return undefined;
		if (event.y === 1) {
			const tab = this.tabHits.find((hit) => event.x >= hit.x0 && event.x < hit.x1);
			if (tab) {
				this.deps.actions.setSidebarTab(tab.tab);
				return { handled: true };
			}
		}
		if (event.y === 0 && this.closeHit && event.x >= this.closeHit.x0 && event.x < this.closeHit.x1) {
			this.deps.actions.toggleSidebar();
			return { handled: true };
		}
		const hit = this.hits.find((candidate) => candidate.y === event.y && event.x >= candidate.x0 && event.x < candidate.x1);
		if (hit) {
			if (hit.navIndex !== undefined) {
				this.deps.getState().sidebarSelected = hit.navIndex;
				this.deps.actions.focusSidebar();
			}
			hit.action();
			return { handled: true };
		}
		// Clicking empty sidebar body focuses it for keyboard navigation.
		if (event.y >= this.bodyStart && event.y < this.bodyStart + this.bodyHeight) {
			this.deps.actions.focusSidebar();
			return { handled: true };
		}
		return undefined;
	}
}
