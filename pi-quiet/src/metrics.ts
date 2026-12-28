/**
 * Pure metrics and layout calculations for Pi Quiet.
 * No Pi runtime imports here so the logic can be unit-tested with Node.
 */

export type Verbosity = "quiet" | "compact" | "full";

export interface UsageLike {
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	totalTokens?: number;
	cost?: { total?: number };
}

export interface UsageEntryLike {
	id?: string;
	type?: string;
	message?: {
		role?: string;
		usage?: UsageLike;
		stopReason?: string;
		durationMs?: number;
		timestamp?: number;
		content?: unknown;
	};
	usage?: UsageLike;
}

export interface UsageTotals {
	/** Uncached input tokens. */
	uncached: number | null;
	/** All inbound tokens: uncached input + cache reads + cache writes. */
	input: number | null;
	output: number | null;
	cacheRead: number | null;
	cacheWrite: number | null;
	total: number | null;
	cost: number | null;
	/** Cache reads divided by all inbound input tokens. */
	cacheRate: number | null;
	assistantReplies: number;
	timedReplies: number;
	lastRate: number | null;
	peakRate: number | null;
	avgRate: number | null;
}

export interface ContextBreakdown {
	system: number;
	messages: number;
	tools: number;
	total: number;
	approximate: true;
}

export const SIDEBAR_MIN_COLUMNS = 26;
export const SIDEBAR_MAX_COLUMNS = 36;
export const SIDEBAR_NARROW_COLUMNS = 96;
export const SIDEBAR_MIN_MAIN_COLUMNS = 44;
export const SIDEBAR_DEFAULT_PERCENT = 24;

function nonNegative(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function finitePositive(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function estimateTextTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

/**
 * Collect token, cache, cost and throughput totals from active-branch entries.
 * Missing provider fields stay null; we never invent zeroes for them.
 */
export function collectUsage(entries: readonly UsageEntryLike[]): UsageTotals {
	const sums = { uncached: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
	const missing = new Set<keyof typeof sums>();
	const seen = new Set<string>();
	let assistantReplies = 0;
	const rates: Array<{ output: number; seconds: number; at: number }> = [];
	let lastRate: number | null = null;

	for (const entry of entries) {
		if (entry.id) {
			if (seen.has(entry.id)) continue;
			seen.add(entry.id);
		}
		const message = entry.message;
		let usage: UsageLike | undefined;
		let expected = false;
		if (entry.type === "message" && message?.role === "assistant") {
			assistantReplies += 1;
			usage = message.usage;
			expected = true;
		} else if (entry.type === "message" && message?.role === "toolResult") {
			usage = message.usage;
		} else if (entry.type === "compaction" || entry.type === "branch_summary" || entry.type === "usage") {
			usage = entry.usage;
			expected = true;
		} else {
			continue;
		}

		if (usage) {
			for (const key of Object.keys(sums) as Array<keyof typeof sums>) {
				const raw = key === "cost" ? usage.cost?.total : usage[key === "uncached" ? "input" : key];
				const value = key === "cost" ? nonNegative(raw) : nonNegative(raw);
				if (value === null) {
					if (expected) missing.add(key);
				} else {
					sums[key] += value;
					if (!Number.isFinite(sums[key])) missing.add(key);
				}
			}
		} else if (expected) {
			for (const key of Object.keys(sums) as Array<keyof typeof sums>) missing.add(key);
		}

		if (entry.type === "message" && message?.role === "assistant" && message.stopReason !== "aborted" && message.stopReason !== "error") {
			const output = nonNegative(message.usage?.output);
			const durationMs = finitePositive(message.durationMs);
			if (output !== null && output > 0 && durationMs !== null) {
				const seconds = durationMs / 1000;
				const rate = output / seconds;
				if (Number.isFinite(rate)) {
					rates.push({ output, seconds, at: typeof message.timestamp === "number" ? message.timestamp : 0 });
					lastRate = rate;
				}
			}
		}
	}

	const uncached = missing.has("uncached") ? null : sums.uncached;
	const cacheRead = missing.has("cacheRead") ? null : sums.cacheRead;
	const cacheWrite = missing.has("cacheWrite") ? null : sums.cacheWrite;
	const output = missing.has("output") ? null : sums.output;
	const input = uncached === null || cacheRead === null || cacheWrite === null ? null : uncached + cacheRead + cacheWrite;
	const total = input === null || output === null ? null : input + output;
	const cost = missing.has("cost") ? null : sums.cost;
	const cacheRate = cacheRead !== null && input !== null && input > 0 ? cacheRead / input : null;

	const totalOutput = rates.reduce((sum, item) => sum + item.output, 0);
	const totalSeconds = rates.reduce((sum, item) => sum + item.seconds, 0);
	const avgRate = totalSeconds > 0 ? totalOutput / totalSeconds : null;
	const peakRate = rates.length > 0 ? Math.max(...rates.map((item) => item.output / item.seconds)) : null;

	return {
		uncached,
		input,
		output,
		cacheRead,
		cacheWrite,
		total,
		cost,
		cacheRate,
		assistantReplies,
		timedReplies: rates.length,
		lastRate,
		peakRate,
		avgRate,
	};
}

export function emptyUsage(): UsageTotals {
	return {
		uncached: null,
		input: null,
		output: null,
		cacheRead: null,
		cacheWrite: null,
		total: null,
		cost: null,
		cacheRate: null,
		assistantReplies: 0,
		timedReplies: 0,
		lastRate: null,
		peakRate: null,
		avgRate: null,
	};
}

/**
 * Approximate context composition using the same chars/4 heuristic Pi uses for
 * estimates. Always surface as approximate; actual usage comes from Pi.
 */
export function contextBreakdown(input: {
	systemPrompt: string;
	messages: readonly unknown[];
	toolsJson: string;
	estimateMessage: (message: unknown) => number;
}): ContextBreakdown {
	const system = estimateTextTokens(input.systemPrompt);
	const messages = input.messages.reduce<number>((sum, message) => sum + Math.max(0, input.estimateMessage(message)), 0);
	const tools = estimateTextTokens(input.toolsJson);
	return { system, messages, tools, total: system + messages + tools, approximate: true };
}

export function formatTokens(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value)) return "—";
	if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`;
	if (value >= 1_000) return `${(value / 1_000).toFixed(value >= 100_000 ? 0 : 1)}k`;
	return String(Math.round(value));
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
	if (value === null || value === undefined || !Number.isFinite(value)) return "—";
	return `${(value * 100).toFixed(digits)}%`;
}

export function formatRate(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) return "—";
	if (value >= 100) return `${value.toFixed(0)} t/s`;
	return `${value.toFixed(1)} t/s`;
}

export function formatDuration(ms: number | null | undefined): string {
	if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
	const seconds = ms / 1000;
	if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : seconds.toFixed(0)}s`;
	const total = Math.floor(seconds);
	const minutes = Math.floor(total / 60);
	const remainder = total % 60;
	if (minutes < 60) return `${minutes}m ${remainder}s`;
	return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatClock(ms: number | null | undefined): string {
	if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
	const total = Math.floor(ms / 1000);
	return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function sidebarWidthFor(totalColumns: number, visible: boolean, preferredPercent = SIDEBAR_DEFAULT_PERCENT): number {
	if (!visible) return 0;
	if (!Number.isFinite(totalColumns) || totalColumns < SIDEBAR_NARROW_COLUMNS) return 0;
	const percent = Number.isFinite(preferredPercent) ? Math.min(40, Math.max(18, preferredPercent)) : SIDEBAR_DEFAULT_PERCENT;
	const desired = Math.round((totalColumns * percent) / 100);
	const clamped = Math.max(SIDEBAR_MIN_COLUMNS, Math.min(SIDEBAR_MAX_COLUMNS, desired));
	const available = Math.max(0, totalColumns - SIDEBAR_MIN_MAIN_COLUMNS);
	return Math.max(0, Math.min(clamped, available));
}

export function sidebarPercentFromColumns(totalColumns: number, columns: number): number {
	if (!Number.isFinite(totalColumns) || totalColumns <= 0) return SIDEBAR_DEFAULT_PERCENT;
	return Math.min(40, Math.max(18, Math.round((columns / totalColumns) * 100)));
}

export function cycleVerbosity(current: Verbosity, step = 1): Verbosity {
	const order: Verbosity[] = ["quiet", "compact", "full"];
	const index = Math.max(0, order.indexOf(current));
	return order[(index + step + order.length) % order.length]!;
}

export function normalizeVerbosity(value: unknown): Verbosity {
	return value === "compact" || value === "full" ? value : "quiet";
}

export function renderMeter(ratio: number | null, width: number): string {
	const safeWidth = Math.max(1, Math.floor(width));
	if (ratio === null || !Number.isFinite(ratio)) return "░".repeat(safeWidth);
	const clamped = Math.min(1, Math.max(0, ratio));
	const filled = Math.round(clamped * safeWidth);
	return `${"█".repeat(filled)}${"░".repeat(Math.max(0, safeWidth - filled))}`;
}

export function makePollSuggestion(windowSize: number, usedTokens: number | null): string | null {
	if (usedTokens === null || !Number.isFinite(usedTokens) || windowSize <= 0) return null;
	const ratio = usedTokens / windowSize;
	if (ratio >= 0.85) return "Context is nearly full · consider compaction";
	if (ratio >= 0.7) return "Context past 70% · compaction available";
	return null;
}
