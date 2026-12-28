import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { normalizeVerbosity, type UsageTotals, type Verbosity, type ContextBreakdown } from "./metrics.ts";

export type SidebarTab = "overview" | "activity" | "resources";

export interface UiConfig {
	version: 1;
	verbosity: Verbosity;
	sidebarVisible: boolean;
	sidebarWidthPercent: number;
	sidebarTab: SidebarTab;
}

export interface ToolRun {
	id: string;
	name: string;
	argsSummary: string;
	args: unknown;
	startedAt: number;
	endedAt?: number;
	durationMs?: number;
	isPartial: boolean;
	isError?: boolean;
	resultSummary?: string;
	resultText?: string;
	parentToolCallId?: string;
}

export interface GitFile {
	path: string;
	status: string;
	untracked: boolean;
	additions?: number;
	deletions?: number;
}

export interface GitSummary {
	branch: string | null;
	files: GitFile[];
	changed: number;
	additions: number;
	deletions: number;
}

export interface ToolInfoLite {
	name: string;
	description?: string;
	active: boolean;
	exposure?: string;
	source?: string;
}

export interface SkillInfo {
	name: string;
	command: string;
	description?: string;
	path?: string;
	scope?: string;
}

export interface ResourceSnapshot {
	tools: ToolInfoLite[];
	skills: SkillInfo[];
	prompts: Array<{ name: string; description?: string }>;
	commands: Array<{ name: string; description?: string; source?: string }>;
	mcp: Array<{ name: string; transport?: string }>;
	instructions: string[];
}

export interface ModelInfo {
	id: string;
	name: string;
	provider: string;
	providerName: string;
	contextWindow: number;
	reasoning: boolean;
}

export interface SessionData {
	model?: ModelInfo;
	thinkingLevel?: string;
	supportedThinking: string[];
	contextUsage?: { tokens: number | null; percent: number | null; contextWindow: number };
	contextBreakdown?: ContextBreakdown;
	usage: UsageTotals;
	working: boolean;
	runStartedAt?: number;
	turnStartedAt?: number;
	lastTurnMs?: number;
	pendingMessages: boolean;
	lastError?: string;
	compactions: number;
	branchCount: number;
	leafId?: string | null;
}

export interface UiState {
	config: UiConfig;
	session: SessionData;
	toolCalls: ToolRun[];
	git: GitSummary | null;
	gitChecked: boolean;
	resources: ResourceSnapshot;
	revision: number;
	sidebarFocused: boolean;
	sidebarSelected: number;
	sidebarScroll: number;
	overlayOpen: boolean;
	message?: string;
}

export const CONFIG_VERSION = 1 as const;

export function defaultUiConfig(): UiConfig {
	return {
		version: CONFIG_VERSION,
		verbosity: "quiet",
		sidebarVisible: true,
		sidebarWidthPercent: 24,
		sidebarTab: "overview",
	};
}

export function defaultResources(): ResourceSnapshot {
	return { tools: [], skills: [], prompts: [], commands: [], mcp: [], instructions: [] };
}

export function defaultSession(): SessionData {
	return {
		supportedThinking: [],
		usage: {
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
		},
		working: false,
		pendingMessages: false,
		compactions: 0,
		branchCount: 0,
	};
}

export function defaultUiState(config: UiConfig = defaultUiConfig()): UiState {
	return {
		config: { ...config },
		session: defaultSession(),
		toolCalls: [],
		git: null,
		gitChecked: false,
		resources: defaultResources(),
		revision: 0,
		sidebarFocused: false,
		sidebarSelected: 0,
		sidebarScroll: 0,
		overlayOpen: false,
	};
}

export function parseUiConfig(text: string | undefined): { config: UiConfig; warning?: string } {
	const base = defaultUiConfig();
	if (text === undefined) return { config: base };
	try {
		const parsed = JSON.parse(text) as Record<string, unknown>;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("expected a JSON object");
		const tab = parsed.sidebarTab;
		const percent = typeof parsed.sidebarWidthPercent === "number" && Number.isFinite(parsed.sidebarWidthPercent)
			? Math.min(40, Math.max(18, Math.round(parsed.sidebarWidthPercent)))
			: base.sidebarWidthPercent;
		return {
			config: {
				version: CONFIG_VERSION,
				verbosity: normalizeVerbosity(parsed.verbosity),
				sidebarVisible: parsed.sidebarVisible !== false,
				sidebarWidthPercent: percent,
				sidebarTab: tab === "activity" || tab === "resources" ? tab : "overview",
			},
		};
	} catch (error) {
		return { config: base, warning: `Could not read pi-quiet.json (${error instanceof Error ? error.message : String(error)}); using defaults.` };
	}
}

export function loadUiConfig(path: string): { config: UiConfig; warning?: string } {
	try {
		return parseUiConfig(readFileSync(path, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { config: defaultUiConfig() };
		return { config: defaultUiConfig(), warning: `Could not read pi-quiet.json: ${error instanceof Error ? error.message : String(error)}` };
	}
}

export function saveUiConfig(path: string, config: UiConfig): string | undefined {
	try {
		const text = `${JSON.stringify(config, null, 2)}\n`;
		mkdirSync(dirname(path), { recursive: true });
		const temp = `${path}.${process.pid}.tmp`;
		writeFileSync(temp, text, "utf8");
		renameSync(temp, path);
		return undefined;
	} catch (error) {
		return `Could not save pi-quiet.json: ${error instanceof Error ? error.message : String(error)}`;
	}
}

export function cycleTab(tab: SidebarTab, step = 1): SidebarTab {
	const tabs: SidebarTab[] = ["overview", "activity", "resources"];
	const index = Math.max(0, tabs.indexOf(tab));
	return tabs[(index + step + tabs.length) % tabs.length]!;
}

export function nextSidebarSelection(index: number, count: number, step: number): number {
	if (count <= 0) return 0;
	return (Math.max(0, index) + step + count) % count;
}
