import type { KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import {
	matchesKey,
	type Component,
	type OverlayOptions,
	type TUI,
	type TuiMouseEvent,
	type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { fit, leftRight, padTo, paint, type Tone } from "./render.ts";

export interface ChoiceItem<T> {
	value: T;
	label: string;
	description?: string;
	badge?: string;
	searchText?: string;
	detail?: string[];
	tone?: Tone;
}

export interface ChoiceMultiOptions<T> {
	isSelected(value: T): boolean;
	onToggle(value: T): void;
}

export interface ChoiceOverlayDeps<T> {
	tui: TUI;
	getTheme(): Theme;
	title: string;
	subtitle?: string;
	items: ChoiceItem<T>[];
	filterable?: boolean;
	emptyText?: string;
	choose(value: T): Promise<string | null | undefined> | string | null | undefined;
	multi?: ChoiceMultiOptions<T>;
}

function bgLine(theme: Theme, line: string, width: number): string {
	return theme.bg("customMessageBg", padTo(line, width));
}

function rule(theme: Theme, width: number): string {
	return bgLine(theme, theme.fg("borderMuted", "─".repeat(width)), width);
}

function headerLine(theme: Theme, title: string, subtitle: string | undefined, width: number): string {
	const left = `${theme.bold(theme.fg("accent", title))}`;
	const right = subtitle ? theme.fg("dim", subtitle) : "";
	return bgLine(theme, ` ${leftRight(left, right, Math.max(0, width - 2))}`, width);
}

export class ChoiceOverlay<T> implements Component {
	private items: ChoiceItem<T>[];
	private filtered: ChoiceItem<T>[];
	private index = 0;
	private scroll = 0;
	private filter = "";
	private busy = false;
	private notice = "";
	private lastListStart = 0;
	private lastListHeight = 0;
	private lastWidth = 80;

	constructor(private readonly deps: ChoiceOverlayDeps<T>) {
		this.items = deps.items;
		this.filtered = deps.items;
	}

	invalidate(): void {}

	private applyFilter(): void {
		const needle = this.filter.trim().toLowerCase();
		if (!needle) {
			this.filtered = this.items;
		} else {
			this.filtered = this.items.filter((item) => {
				const haystack = `${item.label} ${item.description ?? ""} ${item.searchText ?? ""}`.toLowerCase();
				return haystack.includes(needle);
			});
		}
		this.index = Math.max(0, Math.min(this.index, Math.max(0, this.filtered.length - 1)));
		this.scroll = 0;
		this.notice = "";
	}

	render(width: number): string[] {
		const safeWidth = Math.max(10, Math.floor(width));
		this.lastWidth = safeWidth;
		const theme = this.deps.getTheme();
		const rows = Math.max(6, this.deps.tui.terminal.rows);
		const listHeight = Math.max(3, Math.min(14, Math.floor(rows * 0.4)));
		this.lastListHeight = listHeight;
		const lines: string[] = [];
		lines.push(headerLine(theme, this.deps.title, this.deps.subtitle, safeWidth));
		lines.push(rule(theme, safeWidth));

		if (this.deps.filterable) {
			const filterText = this.filter
				? `${paint(theme, "muted", "filter")} ${theme.fg("text", this.filter)}`
				: paint(theme, "dim", "Type to filter");
			lines.push(bgLine(theme, ` ${filterText}`, safeWidth));
		}

		const count = this.filtered.length;
		if (count === 0) {
			lines.push(bgLine(theme, ` ${paint(theme, "dim", this.deps.emptyText ?? "No matches")}`, safeWidth));
			this.lastListStart = lines.length - 1;
		} else {
			if (this.index < this.scroll) this.scroll = this.index;
			if (this.index >= this.scroll + listHeight) this.scroll = this.index - listHeight + 1;
			this.scroll = Math.max(0, Math.min(this.scroll, Math.max(0, count - listHeight)));
			this.lastListStart = lines.length;
			const inner = safeWidth - 4;
			for (let row = 0; row < listHeight; row++) {
				const itemIndex = this.scroll + row;
				const item = this.filtered[itemIndex];
				if (!item) {
					lines.push(bgLine(theme, "", safeWidth));
					continue;
				}
				const selected = itemIndex === this.index;
				const marker = selected ? theme.fg("accent", "▸") : " ";
				const check = this.deps.multi ? `${this.deps.multi.isSelected(item.value) ? theme.fg("success", "[x]") : theme.fg("dim", "[ ]")} ` : "";
				const badge = item.badge ? ` ${paint(theme, "dim", item.badge)}` : "";
				const desc = item.description ? `  ${paint(theme, "dim", item.description)}` : "";
				const label = selected ? theme.bold(paint(theme, item.tone ?? "accent", item.label)) : paint(theme, item.tone ?? "text", item.label);
				const content = leftRight(`${marker} ${check}${label}${desc}`, badge.trim(), inner);
				const line = ` ${selected ? theme.fg("accent", "▸") : " "} ${content} `;
				lines.push(bgLine(theme, line, safeWidth));
			}
		}

		const selected = this.filtered[this.index];
		const detail = selected?.detail ?? (selected?.description ? [selected.description] : []);
		if (detail.length > 0) {
			lines.push(rule(theme, safeWidth));
			const detailHeight = Math.max(1, Math.min(8, Math.floor(rows * 0.2)));
			for (let i = 0; i < detailHeight; i++) {
				const text = detail[i];
				lines.push(bgLine(theme, ` ${text ? paint(theme, "muted", text) : ""}`, safeWidth));
			}
		}

		lines.push(rule(theme, safeWidth));
		const notice = this.notice || (this.busy ? "Working…" : "");
		if (notice) {
			lines.push(bgLine(theme, ` ${paint(theme, this.busy ? "warning" : "error", notice)}`, safeWidth));
		}
		const hint = this.deps.multi
			? "↑↓ move · Space toggle · Esc close"
			: `${this.deps.filterable ? "type filter · " : ""}↑↓ move · Enter select · Esc close`;
		lines.push(bgLine(theme, ` ${paint(theme, "dim", hint)}`, safeWidth));
		return lines;
	}

	handleInput(data: string): void {
		if (this.busy) return;
		if (matchesKey(data, "escape")) {
			this.doneCancel();
			return;
		}
		if (matchesKey(data, "up")) {
			this.index = Math.max(0, this.index - 1);
			this.deps.tui.requestRender();
			return;
		}
		if (matchesKey(data, "down")) {
			this.index = Math.min(Math.max(0, this.filtered.length - 1), this.index + 1);
			this.deps.tui.requestRender();
			return;
		}
		if (matchesKey(data, "pageUp")) {
			this.index = Math.max(0, this.index - this.lastListHeight);
			this.deps.tui.requestRender();
			return;
		}
		if (matchesKey(data, "pageDown")) {
			this.index = Math.min(Math.max(0, this.filtered.length - 1), this.index + this.lastListHeight);
			this.deps.tui.requestRender();
			return;
		}
		if (this.deps.multi && (matchesKey(data, "space") || matchesKey(data, "enter") || matchesKey(data, "return"))) {
			const item = this.filtered[this.index];
			if (item) {
				this.deps.multi.onToggle(item.value);
				this.deps.tui.requestRender();
			}
			return;
		}
		if (!this.deps.multi && (matchesKey(data, "enter") || matchesKey(data, "return"))) {
			const item = this.filtered[this.index];
			if (item) void this.choose(item.value);
			return;
		}
		if (this.deps.filterable) {
			if (matchesKey(data, "backspace")) {
				if (this.filter.length > 0) {
					this.filter = this.filter.slice(0, -1);
					this.applyFilter();
					this.deps.tui.requestRender();
				}
				return;
			}
			if (data.length === 1 && data >= " " && data !== "\x7f") {
				this.filter += data;
				this.applyFilter();
				this.deps.tui.requestRender();
			}
		}
	}

	private async choose(value: T): Promise<void> {
		this.busy = true;
		this.notice = "";
		this.deps.tui.requestRender();
		let error: string | null | undefined;
		try {
			error = await this.deps.choose(value);
		} catch (cause) {
			error = cause instanceof Error ? cause.message : String(cause);
		}
		this.busy = false;
		if (error) {
			this.notice = error;
			this.deps.tui.requestRender();
			return;
		}
		this.finish?.(value);
	}

	// Assigned by openChoiceOverlay; kept separate so custom() owns the completion callback.
	finish?: (value: T | undefined) => void;

	private doneCancel(): void {
		this.finish?.(undefined);
	}

	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (event.type === "wheel") {
			const delta = -(event.wheelDelta ?? 0);
			this.index = Math.max(0, Math.min(Math.max(0, this.filtered.length - 1), this.index + delta));
			this.deps.tui.requestRender();
			return { handled: true };
		}
		if (event.type === "click" && event.button === "left") {
			const row = event.y - this.lastListStart;
			if (row >= 0 && row < this.lastListHeight) {
				const itemIndex = this.scroll + row;
				if (this.filtered[itemIndex]) {
					this.index = itemIndex;
					if (event.clickCount === 2) {
						if (this.deps.multi) this.deps.multi.onToggle(this.filtered[itemIndex]!.value);
						else void this.choose(this.filtered[itemIndex]!.value);
					}
					this.deps.tui.requestRender();
					return { handled: true };
				}
			}
		}
		return undefined;
	}
}

export interface TextOverlayDeps {
	tui: TUI;
	getTheme(): Theme;
	title: string;
	subtitle?: string;
	getLines(width: number): string[];
	onKey?: (data: string) => boolean;
	hints?: string;
}

export class TextOverlay implements Component {
	private scroll = 0;
	private width = 80;
	private bodyHeight = 10;
	private bodyLines: string[] = [];

	constructor(private readonly deps: TextOverlayDeps) {}

	invalidate(): void {}

	render(width: number): string[] {
		const safeWidth = Math.max(10, Math.floor(width));
		this.width = safeWidth;
		const theme = this.deps.getTheme();
		const rows = Math.max(8, this.deps.tui.terminal.rows);
		const available = Math.max(3, Math.floor(rows * 0.7) - 4);
		this.bodyHeight = available;
		this.bodyLines = this.deps.getLines(safeWidth - 2);
		const maxScroll = Math.max(0, this.bodyLines.length - this.bodyHeight);
		this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
		const lines: string[] = [];
		lines.push(headerLine(theme, this.deps.title, this.deps.subtitle, safeWidth));
		lines.push(rule(theme, safeWidth));
		for (let i = 0; i < this.bodyHeight; i++) {
			const line = this.bodyLines[this.scroll + i] ?? "";
			lines.push(bgLine(theme, ` ${line}`, safeWidth));
		}
		if (this.bodyLines.length > this.bodyHeight) {
			lines.push(rule(theme, safeWidth));
			const position = `${this.scroll + 1}-${Math.min(this.bodyLines.length, this.scroll + this.bodyHeight)} / ${this.bodyLines.length}`;
			lines.push(bgLine(theme, ` ${paint(theme, "dim", `↑↓ scroll · ${position}`)}`, safeWidth));
		}
		lines.push(rule(theme, safeWidth));
		lines.push(bgLine(theme, ` ${paint(theme, "dim", this.deps.hints ?? "↑↓ scroll · Esc close")}`, safeWidth));
		return lines;
	}

	handleInput(data: string): void {
		if (matchesKey(data, "escape")) {
			this.close?.();
			return;
		}
		if (matchesKey(data, "up")) {
			this.scroll = Math.max(0, this.scroll - 1);
			this.deps.tui.requestRender();
			return;
		}
		if (matchesKey(data, "down")) {
			this.scroll += 1;
			this.deps.tui.requestRender();
			return;
		}
		if (matchesKey(data, "pageUp")) {
			this.scroll = Math.max(0, this.scroll - Math.max(1, this.bodyHeight - 1));
			this.deps.tui.requestRender();
			return;
		}
		if (matchesKey(data, "pageDown")) {
			this.scroll += Math.max(1, this.bodyHeight - 1);
			this.deps.tui.requestRender();
			return;
		}
		if (this.deps.onKey?.(data)) {
			this.deps.tui.requestRender();
		}
	}

	close?: () => void;

	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (event.type === "wheel") {
			this.scroll = Math.max(0, this.scroll - (event.wheelDelta ?? 0));
			this.deps.tui.requestRender();
			return { handled: true };
		}
		return undefined;
	}
}

export async function openChoiceOverlay<T>(
	deps: Omit<ChoiceOverlayDeps<T>, "tui">,
	open: (factory: (tui: TUI, theme: Theme, keybindings: KeybindingsManager, done: (value: T | undefined) => void) => Component, options: { overlay: true; overlayOptions: OverlayOptions }) => Promise<T | undefined>,
): Promise<T | undefined> {
	return open((tui, theme, _keybindings, done) => {
		const d: ChoiceOverlayDeps<T> = { ...deps, tui };
		const overlay = new ChoiceOverlay<T>(d);
		overlay.finish = done;
		return overlay;
	}, { overlay: true, overlayOptions: { anchor: "center", width: "78%", maxHeight: "82%" } });
}

export async function openTextOverlay(
	deps: Omit<TextOverlayDeps, "tui">,
	open: (factory: (tui: TUI, theme: Theme, keybindings: KeybindingsManager, done: (value: undefined) => void) => Component, options: { overlay: true; overlayOptions: OverlayOptions }) => Promise<undefined>,
): Promise<undefined> {
	return open((tui, theme, _keybindings, done) => {
		const overlay = new TextOverlay({ ...deps, tui });
		overlay.close = () => done(undefined);
		return overlay;
	}, { overlay: true, overlayOptions: { anchor: "center", width: "86%", maxHeight: "86%" } });
}
