import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { renderMeter } from "./metrics.ts";

export type Tone = "text" | "muted" | "dim" | "accent" | "success" | "warning" | "error" | "mdHeading";

export function paint(theme: Theme, tone: Tone, text: string): string {
	return theme.fg(tone, text);
}

export function bold(text: string, theme?: Theme): string {
	return theme ? theme.bold(text) : text;
}

export function fit(text: string, width: number, ellipsis = "…"): string {
	return truncateToWidth(text, Math.max(0, Math.floor(width)), ellipsis);
}

export function padTo(text: string, width: number): string {
	const safeWidth = Math.max(0, Math.floor(width));
	const clipped = fit(text, safeWidth);
	return clipped + " ".repeat(Math.max(0, safeWidth - visibleWidth(clipped)));
}

export function leftRight(left: string, right: string, width: number): string {
	const safeWidth = Math.max(0, Math.floor(width));
	if (!right) return padTo(left, safeWidth);
	const rightFitted = fit(right, safeWidth);
	const rightWidth = visibleWidth(rightFitted);
	const leftWidth = Math.max(0, safeWidth - rightWidth - 1);
	const leftFitted = fit(left, leftWidth);
	return leftFitted + " ".repeat(Math.max(0, safeWidth - visibleWidth(leftFitted) - rightWidth)) + rightFitted;
}

export function panelLine(theme: Theme, content: string, width: number): string {
	return theme.bg("customMessageBg", padTo(content, width));
}

export function meter(theme: Theme, ratio: number | null, width: number): string {
	const bar = renderMeter(ratio, width);
	if (ratio === null) return theme.fg("dim", bar);
	const filled = Math.round(Math.min(1, Math.max(0, ratio)) * Math.max(1, Math.floor(width)));
	return theme.fg("accent", bar.slice(0, filled)) + theme.fg("dim", bar.slice(filled));
}

export function sectionHeading(theme: Theme, text: string): string {
	return theme.bold(theme.fg("dim", text.toUpperCase()));
}

export function divider(theme: Theme, width: number): string {
	return theme.fg("borderMuted", "─".repeat(Math.max(0, width)));
}

export function statusDot(theme: Theme, working: boolean): string {
	return working ? theme.fg("warning", "●") : theme.fg("success", "●");
}

export function shortId(id: string | null | undefined): string {
	if (!id) return "—";
	return id.slice(0, 8);
}

export function quantizeWidth(width: number): number {
	return Math.max(1, Math.floor(width));
}
