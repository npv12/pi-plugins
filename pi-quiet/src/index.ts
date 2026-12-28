import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { estimateTokens, getAgentDir } from "@earendil-works/pi-coding-agent";
import { getSupportedThinkingLevels, type Model } from "@earendil-works/pi-ai";
import type { TUI } from "@earendil-works/pi-tui";
import type { QuietActions } from "./actions.ts";
import { readGitDiff, readGitSummary, readSkillPreview, refreshResourcesData } from "./data.ts";
import { QuietEditor } from "./editor.ts";
import { QuietFooter } from "./footer.ts";
import {
	collectUsage,
	contextBreakdown,
	cycleVerbosity,
	emptyUsage,
	formatPercent,
	formatRate,
	formatTokens,
	normalizeVerbosity,
	sidebarWidthFor,
	type Verbosity,
} from "./metrics.ts";
import {
	openChoiceOverlay,
	openTextOverlay,
	type ChoiceItem,
} from "./overlays.ts";
import { meter, paint, sectionHeading } from "./render.ts";
import { QuietSidebar } from "./sidebar.ts";
import {
	defaultResources,
	defaultSession,
	defaultUiState,
	loadUiConfig,
	saveUiConfig,
	type GitFile,
	type ResourceSnapshot,
	type UiState,
} from "./state.ts";
import { createToolRenderer } from "./tool-view.ts";
import { argsSummary, displayToolName, resultSummary, resultText } from "./tool-summary.ts";
import { QuietTopBar } from "./topbar.ts";
import { installWorkspace, type WorkspaceHandle } from "./workspace.ts";

const EXTENSION_NAME = "pi-quiet";

export default function piQuiet(pi: ExtensionAPI): void {
	const configPath = join(getAgentDir(), "pi-quiet.json");
	const loaded = loadUiConfig(configPath);
	let configWarning = loaded.warning;
	const state: UiState = defaultUiState(loaded.config);

	let currentCtx: ExtensionContext | undefined;
	let activeTui: TUI | undefined;
	let activeEditor: QuietEditor | undefined;
	let workspace: WorkspaceHandle | undefined;
	let sidebarComp: QuietSidebar | undefined;
	let topbarComp: QuietTopBar | undefined;
	let branchUnsub: (() => void) | undefined;
	let footerDataRef: { getGitBranch(): string | null; onBranchChange(cb: () => void): () => void } | undefined;
	let cachedTheme: Theme | undefined;
	let gitTimer: ReturnType<typeof setTimeout> | undefined;
	let gitInFlight = false;
	let gitPending = false;
	let saveWarningShown = false;
	let sidebarNarrowWarned = false;

	const safe = (fn: () => void): void => {
		try {
			fn();
		} catch {
			// Host UI may already be gone during shutdown.
		}
	};

	const liveCtx = (): ExtensionContext | undefined => {
		const ctx = currentCtx;
		if (!ctx) return undefined;
		try {
			void ctx.mode;
		} catch {
			currentCtx = undefined;
			return undefined;
		}
		return ctx;
	};

	const getTheme = (fallback?: Theme): Theme => {
		const ctx = liveCtx();
		let theme: Theme | undefined;
		try {
			theme = ctx?.ui.getTheme("quiet-mocha") ?? ctx?.ui.theme;
		} catch {
			theme = ctx?.ui.theme;
		}
		theme = theme ?? cachedTheme ?? fallback;
		if (!theme) throw new Error("Theme unavailable");
		cachedTheme = theme;
		return theme;
	};

	const changed = (render = true): void => {
		state.revision += 1;
		if (render) activeTui?.requestRender();
	};

	const saveConfig = (): void => {
		const warning = saveUiConfig(configPath, state.config);
		if (warning && !saveWarningShown) {
			saveWarningShown = true;
			liveCtx()?.ui.notify(warning, "warning");
		}
	};

	const refreshSessionData = (ctx: ExtensionContext): void => {
		const previous = state.session;
		const model = ctx.model;
		let providerName = model?.provider ?? "";
		try {
			if (model && typeof ctx.modelRegistry.getProviderDisplayName === "function") {
				providerName = ctx.modelRegistry.getProviderDisplayName(model.provider) ?? providerName;
			}
		} catch {
			// fallback to provider id
		}
		const modelInfo = model
			? {
					id: model.id,
					name: model.name ?? model.id,
					provider: model.provider,
					providerName,
					contextWindow: model.contextWindow,
					reasoning: Boolean(model.reasoning),
				}
			: undefined;
		let supportedThinking: string[] = [];
		try {
			supportedThinking = model ? (getSupportedThinkingLevels(model) as string[]) : [];
		} catch {
			supportedThinking = [];
		}
		let thinkingLevel: string | undefined;
		try {
			thinkingLevel = ctx.thinkingLevel ?? pi.getThinkingLevel();
		} catch {
			thinkingLevel = ctx.thinkingLevel;
		}
		let usage = emptyUsage();
		let compactions = 0;
		let branchCount = 0;
		let leafId: string | null | undefined;
		let lastError: string | undefined;
		try {
			const branch = ctx.sessionManager.getBranch();
			branchCount = branch.length;
			compactions = branch.filter((entry) => entry.type === "compaction").length;
			leafId = ctx.sessionManager.getLeafId?.();
			usage = collectUsage(branch as never);
			const lastMessage = [...branch].reverse().find((entry) => entry.type === "message") as
				| { message?: { role?: string; stopReason?: string; errorMessage?: string } }
				| undefined;
			if (lastMessage?.message?.role === "assistant" && (lastMessage.message.stopReason === "error" || lastMessage.message.errorMessage)) {
				lastError = lastMessage.message.errorMessage ?? "Model request failed";
			}
		} catch {
			// keep safe defaults
		}
		let contextUsage: UiState["session"]["contextUsage"];
		try {
			const usageInfo = ctx.getContextUsage();
			contextUsage = usageInfo
				? { tokens: usageInfo.tokens, percent: usageInfo.percent, contextWindow: usageInfo.contextWindow }
				: undefined;
		} catch {
			contextUsage = undefined;
		}
		let breakdown: UiState["session"]["contextBreakdown"];
		try {
			const activeNames = new Set(pi.getActiveTools());
			const activeTools = pi.getAllTools()
				.filter((tool) => activeNames.has(tool.name))
				.map((tool) => ({
					name: tool.name,
					description: tool.description,
					parameters: tool.parameters,
					promptGuidelines: tool.promptGuidelines,
				}));
			const projection = ctx.sessionManager.buildSessionProjection();
			breakdown = contextBreakdown({
				systemPrompt: ctx.getSystemPrompt(),
				messages: projection.messages,
				toolsJson: JSON.stringify(activeTools),
				estimateMessage: (message) => estimateTokens(message as never),
			});
		} catch {
			breakdown = undefined;
		}
		let working = false;
		let pendingMessages = false;
		try {
			working = !ctx.isIdle();
			pendingMessages = ctx.hasPendingMessages();
		} catch {
			// keep false
		}
		state.session = {
			...previous,
			model: modelInfo,
			thinkingLevel,
			supportedThinking,
			contextUsage,
			contextBreakdown: breakdown,
			usage,
			working,
			pendingMessages,
			lastError,
			compactions,
			branchCount,
			leafId,
		};
	};

	const refreshResources = (ctx: ExtensionContext): void => {
		try {
			state.resources = refreshResourcesData(pi, ctx);
		} catch {
			// keep previous snapshot
		}
	};

	const gitBranch = (): string | null => {
		try {
			return footerDataRef?.getGitBranch() ?? state.git?.branch ?? null;
		} catch {
			return state.git?.branch ?? null;
		}
	};

	const scheduleGitRefresh = (delay = 180): void => {
		if (gitTimer) clearTimeout(gitTimer);
		gitTimer = setTimeout(() => {
			gitTimer = undefined;
			void refreshGitNow();
		}, delay);
		gitTimer.unref?.();
	};

	const refreshGitNow = async (): Promise<void> => {
		if (gitInFlight) {
			gitPending = true;
			return;
		}
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		gitInFlight = true;
		try {
			const summary = await readGitSummary(pi, ctx.cwd, gitBranch());
			if (!liveCtx()) return;
			state.git = summary;
			state.gitChecked = true;
			changed();
		} finally {
			gitInFlight = false;
			if (gitPending) {
				gitPending = false;
				scheduleGitRefresh(40);
			}
		}
	};

	const sidebarVisible = (): boolean => state.config.sidebarVisible;
	const sidebarWidth = (columns: number): number => sidebarWidthFor(columns, sidebarVisible(), state.config.sidebarWidthPercent);

	const focusSidebar = (): void => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		if (!activeTui || !sidebarComp) {
			ctx.ui.notify("Quiet sidebar requires fullscreen mode.", "warning");
			return;
		}
		const width = sidebarWidth(activeTui.terminal.columns);
		if (width <= 0 && state.config.sidebarVisible) {
			if (!sidebarNarrowWarned) {
				sidebarNarrowWarned = true;
				ctx.ui.notify("Narrow terminal: focus mode hides the sidebar automatically. Widen the terminal to show it.", "info");
			}
			return;
		}
		sidebarNarrowWarned = false;
		if (!state.config.sidebarVisible) {
			state.config.sidebarVisible = true;
			saveConfig();
		}
		state.sidebarFocused = true;
		activeTui.setFocus(sidebarComp);
		changed();
	};

	const blurSidebar = (): void => {
		state.sidebarFocused = false;
		if (activeEditor && activeTui) {
			try {
				activeTui.setFocus(activeEditor);
			} catch {
				// focus target may be gone
			}
		}
		changed();
	};

	const setSidebarVisible = (visible: boolean): void => {
		if (state.config.sidebarVisible === visible) return;
		state.config.sidebarVisible = visible;
		saveConfig();
		if (!visible) {
			state.sidebarFocused = false;
			if (activeEditor && activeTui) {
				try {
					activeTui.setFocus(activeEditor);
				} catch {
					// ignore
				}
			}
		}
		changed();
	};

	const toggleSidebar = (): void => {
		if (state.config.sidebarVisible) setSidebarVisible(false);
		else {
			setSidebarVisible(true);
			state.sidebarFocused = true;
			if (activeTui && sidebarComp) activeTui.setFocus(sidebarComp);
			changed();
		}
	};

	const setTab = (tab: UiState["config"]["sidebarTab"]): void => {
		if (state.config.sidebarTab === tab) return;
		state.config.sidebarTab = tab;
		state.sidebarSelected = 0;
		state.sidebarScroll = 0;
		saveConfig();
		changed();
	};

	const setVerbosity = (verbosity: Verbosity): void => {
		const next = normalizeVerbosity(verbosity);
		if (state.config.verbosity === next) return;
		state.config.verbosity = next;
		saveConfig();
		activeEditor?.invalidate();
		changed();
	};

	const markOverlay = async <T>(fn: () => Promise<T>): Promise<T> => {
		if (state.overlayOpen) return undefined as T;
		state.overlayOpen = true;
		try {
			return await fn();
		} catch (error) {
			liveCtx()?.ui.notify(`Quiet overlay failed: ${error instanceof Error ? error.message : String(error)}`, "error");
			return undefined as T;
		} finally {
			state.overlayOpen = false;
			changed();
		}
	};

	// ---------------------------------------------------------------------
	// Overlays
	// ---------------------------------------------------------------------

	const modelChoices = (ctx: ExtensionContext): Model<any>[] => {
		const seen = new Set<string>();
		const result: Model<any>[] = [];
		const add = (model: Model<any> | undefined): void => {
			if (!model) return;
			const key = `${model.provider}\0${model.id}`;
			if (seen.has(key)) return;
			seen.add(key);
			result.push(model);
		};
		if (ctx.scopedModels.length > 0) {
			for (const scoped of ctx.scopedModels) add(scoped.model);
		} else {
			try {
				for (const model of ctx.modelRegistry.getAvailable()) add(model);
			} catch {
				// fall through to current model
			}
		}
		add(ctx.model);
		return result;
	};

	const providerLabel = (ctx: ExtensionContext, provider: string): string => {
		try {
			return ctx.modelRegistry.getProviderDisplayName(provider) ?? provider;
		} catch {
			return provider;
		}
	};

	const openModelPicker = async (): Promise<void> => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		const models = modelChoices(ctx);
		if (models.length === 0) {
			ctx.ui.notify("No configured models available.", "warning");
			return;
		}
		await markOverlay(() =>
			openChoiceOverlay<Model<any>>(
				{
					getTheme: () => getTheme(),
					title: "Model",
					subtitle: "Configured / scoped models",
					filterable: true,
					items: models.map((model) => {
						const current = ctx.model && ctx.model.provider === model.provider && ctx.model.id === model.id;
						const thinking = model.reasoning ? (getSupportedThinkingLevels(model) as string[]).join(", ") : "off";
						return {
							value: model,
							label: model.name ?? model.id,
							badge: formatTokens(model.contextWindow),
							description: `${providerLabel(ctx, model.provider)}${current ? " · current" : ""}`,
							searchText: `${model.provider} ${model.id} ${model.name ?? ""}`,
							detail: [
								`Provider: ${providerLabel(ctx, model.provider)}`,
								`Model: ${model.id}`,
								`Context window: ${formatTokens(model.contextWindow)}`,
								`Reasoning levels: ${thinking}`,
							],
						};
					}),
					choose: async (model) => {
						const c = liveCtx();
						if (!c) return "Session is no longer active.";
						if (!c.isIdle()) return "Pi is working — finish or interrupt the current run before changing models.";
						let ok = false;
						try {
							ok = await pi.setModel(model);
						} catch (error) {
							return error instanceof Error ? error.message : String(error);
						}
						if (!ok) return "Authentication is not configured for this model.";
						refreshSessionData(c);
						refreshResources(c);
						changed();
						return null;
					},
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
	};

	const openThinkingPicker = async (): Promise<void> => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		const model = ctx.model;
		const levels = model ? (getSupportedThinkingLevels(model) as string[]) : [];
		if (!model || levels.length <= 1) {
			ctx.ui.notify("The active model does not expose reasoning levels.", "info");
			return;
		}
		const current = state.session.thinkingLevel ?? ctx.thinkingLevel ?? "off";
		await markOverlay(() =>
			openChoiceOverlay<string>(
				{
					getTheme: () => getTheme(),
					title: "Reasoning level",
					subtitle: model.name ?? model.id,
					items: levels.map((level) => ({
						value: level,
						label: level,
						description: level === current ? "current" : undefined,
						tone: level === current ? "accent" : "text",
						detail: [`Model: ${model.name ?? model.id}`, `Supported: ${levels.join(", ")}`],
					})),
					choose: async (level) => {
						const c = liveCtx();
						if (!c) return "Session is no longer active.";
						if (!c.isIdle()) return "Pi is working — wait for the current run to finish before changing reasoning.";
						pi.setThinkingLevel(level as Parameters<ExtensionAPI["setThinkingLevel"]>[0]);
						state.session.thinkingLevel = level;
						changed();
						return null;
					},
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
	};

	const openToolsPicker = async (): Promise<void> => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		refreshResources(ctx);
		if (state.resources.tools.length === 0) {
			ctx.ui.notify("No tools available.", "info");
			return;
		}
		await markOverlay(() =>
			openChoiceOverlay<string>(
				{
					getTheme: () => getTheme(),
					title: "Enabled tools",
					subtitle: "Space toggles · changes apply to the next request",
					filterable: true,
					items: state.resources.tools.map((tool) => ({
						value: tool.name,
						label: tool.name,
						description: tool.description,
						badge: tool.active ? "active" : "off",
						searchText: `${tool.name} ${tool.description ?? ""}`,
						detail: [
							tool.description ?? "No description",
							`Source: ${tool.source ?? "—"}${tool.exposure ? ` · ${tool.exposure}` : ""}`,
						],
					})),
					multi: {
						isSelected: (name) => Boolean(state.resources.tools.find((tool) => tool.name === name)?.active),
						onToggle: (name) => {
							const active = new Set<string>();
							try {
								for (const tool of pi.getActiveTools()) active.add(tool);
							} catch {
								// start from empty
							}
							if (active.has(name)) active.delete(name);
							else active.add(name);
							try {
								pi.setActiveTools([...active]);
							} catch (error) {
								liveCtx()?.ui.notify(`Could not update tools: ${error instanceof Error ? error.message : String(error)}`, "error");
							}
							const c = liveCtx();
							if (c) refreshResources(c);
							changed();
						},
					},
					choose: async () => null,
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
	};

	const openSkillsPicker = async (): Promise<void> => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		refreshResources(ctx);
		if (state.resources.skills.length === 0) {
			ctx.ui.notify("No skills are currently loaded.", "info");
			return;
		}
		await markOverlay(() =>
			openChoiceOverlay<ResourceSnapshot["skills"][number]>(
				{
					getTheme: () => getTheme(),
					title: "Skills",
					subtitle: "Enter inserts into the draft without sending",
					filterable: true,
					items: state.resources.skills.map((skill) => ({
						value: skill,
						label: skill.command,
						description: skill.description,
						searchText: `${skill.name} ${skill.description ?? ""}`,
						detail: readSkillPreview(skill.path),
					})),
					choose: async (skill) => {
						const c = liveCtx();
						if (!c) return "Session is no longer active.";
						try {
							c.ui.pasteToEditor(`${skill.command} `);
						} catch {
							try {
								c.ui.setEditorText(`${c.ui.getEditorText()}${skill.command} `);
							} catch {
								return "Could not insert the skill command into the editor.";
							}
						}
						if (activeTui && activeEditor) activeTui.setFocus(activeEditor);
						return null;
					},
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
	};

	const openDiffInspector = async (): Promise<void> => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		await refreshGitNow();
		const git = state.git;
		if (!git || git.files.length === 0) {
			ctx.ui.notify("No git changes to inspect.", "info");
			return;
		}
		const selected = await markOverlay(() =>
			openChoiceOverlay<GitFile>(
				{
					getTheme: () => getTheme(),
					title: "Changes",
					subtitle: `${git.changed} files · +${git.additions} -${git.deletions} · read-only`,
					filterable: true,
					items: git.files.map((file) => ({
						value: file,
						label: file.path,
						description: file.status,
						badge: file.additions !== undefined || file.deletions !== undefined ? `+${file.additions ?? 0} -${file.deletions ?? 0}` : undefined,
						searchText: `${file.path} ${file.status}`,
						detail: [`Status: ${file.status}`, `Path: ${file.path}`, "Read-only inspector: no files are modified."],
					})),
					choose: async () => null,
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
		if (!selected) return;
		const diff = await readGitDiff(pi, ctx.cwd, selected);
		await markOverlay(() =>
			openTextOverlay(
				{
					getTheme: () => getTheme(),
					title: `Diff · ${selected.path}`,
					subtitle: selected.status,
					getLines: (width) => {
						const theme = getTheme();
						void width;
						return diff.split("\n").map((line) => {
							if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ") || line.startsWith("index ")) {
								return theme.fg("dim", line);
							}
							if (line.startsWith("@@")) return theme.fg("accent", line);
							if (line.startsWith("+")) return theme.fg("success", line);
							if (line.startsWith("-")) return theme.fg("error", line);
							return theme.fg("text", line);
						});
					},
					hints: "Read-only · ↑↓ scroll · Esc close",
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
	};

	const openToolDetails = async (toolCallId: string): Promise<void> => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		const call = state.toolCalls.find((item) => item.id === toolCallId);
		if (!call) {
			ctx.ui.notify("Tool call is no longer in the recent activity buffer.", "info");
			return;
		}
		await markOverlay(() =>
			openTextOverlay(
				{
					getTheme: () => getTheme(),
					title: displayToolName(call.name),
					subtitle: call.isPartial ? "running" : call.durationMs !== undefined ? `${(call.durationMs / 1000).toFixed(1)}s` : "completed",
					getLines: () => {
						const theme = getTheme();
						const lines: string[] = [];
						lines.push(theme.fg("muted", `Args: ${call.argsSummary || "—"}`));
						lines.push(theme.fg("muted", `Status: ${call.isPartial ? "running" : call.isError ? "error" : "ok"}`));
						if (call.resultSummary) lines.push(theme.fg(call.isError ? "error" : "success", `Result: ${call.resultSummary}`));
						lines.push("");
						lines.push(sectionHeading(theme, "Arguments"));
						const argsText = JSON.stringify(call.args ?? {}, null, 2);
						for (const line of argsText.split("\n").slice(0, 80)) lines.push(theme.fg("dim", line));
						lines.push("");
						lines.push(sectionHeading(theme, "Output"));
						const text = call.resultText?.trim();
						if (!text) {
							lines.push(theme.fg("dim", call.isPartial ? "Still running…" : "(no text output recorded)"));
						} else {
							for (const line of text.split("\n").slice(0, 400)) {
								lines.push(theme.fg(call.isError ? "error" : "text", line));
							}
						}
						return lines;
					},
					hints: "↑↓ scroll · Esc close",
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
	};

	const openContextDetails = async (): Promise<void> => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		refreshSessionData(ctx);
		await markOverlay(() =>
			openTextOverlay(
				{
					getTheme: () => getTheme(),
					title: "Context window",
					subtitle: state.session.model ? state.session.model.name : "no model",
					getLines: (width) => {
						const theme = getTheme();
						const session = state.session;
						const usage = session.usage;
						const percent = session.contextUsage?.percent;
						const ratio = percent === null || percent === undefined ? null : percent / 100;
						const lines: string[] = [];
						lines.push(`${theme.bold(theme.fg("accent", percent !== null && percent !== undefined ? `${Math.round(percent)}%` : "—"))} ${theme.fg("muted", `of ${formatTokens(session.contextUsage?.contextWindow ?? session.model?.contextWindow)} context`)}`);
						lines.push(meter(theme, ratio, Math.max(8, width - 2)));
						lines.push(theme.fg("muted", `${formatTokens(session.contextUsage?.tokens)} / ${formatTokens(session.contextUsage?.contextWindow ?? session.model?.contextWindow)} tokens`));
						lines.push("");
						lines.push(sectionHeading(theme, "Approximate breakdown"));
						if (session.contextBreakdown) {
							const b = session.contextBreakdown;
							lines.push(`${paint(theme, "muted", "System prompt")}  ${theme.fg("text", `~${formatTokens(b.system)}`)}`);
							lines.push(`${paint(theme, "muted", "Messages")}       ${theme.fg("text", `~${formatTokens(b.messages)}`)}`);
							lines.push(`${paint(theme, "muted", "Tool schemas")}   ${theme.fg("text", `~${formatTokens(b.tools)}`)}`);
							lines.push(`${paint(theme, "muted", "Total")}          ${theme.fg("text", `~${formatTokens(b.total)}`)}`);
							lines.push(theme.fg("dim", "Approximate from chars/4. Actual usage comes from Pi."));
						} else {
							lines.push(theme.fg("dim", "Breakdown unavailable for this session."));
						}
						lines.push("");
						lines.push(sectionHeading(theme, "Session usage"));
						lines.push(`${paint(theme, "muted", "Input (all inbound)")}  ${theme.fg("text", formatTokens(usage.input))}`);
						lines.push(`${paint(theme, "muted", "  uncached input")}    ${theme.fg("text", formatTokens(usage.uncached))}`);
						lines.push(`${paint(theme, "muted", "  cache read")}        ${theme.fg("text", formatTokens(usage.cacheRead))}`);
						lines.push(`${paint(theme, "muted", "  cache write")}       ${theme.fg("text", formatTokens(usage.cacheWrite))}`);
						lines.push(`${paint(theme, "muted", "Output")}              ${theme.fg("text", formatTokens(usage.output))}`);
						lines.push(`${paint(theme, "muted", "Total tokens")}        ${theme.fg("text", formatTokens(usage.total))}`);
						if (usage.cost !== null) lines.push(`${paint(theme, "muted", "Estimated cost")}      ${theme.fg("text", `$${usage.cost.toFixed(4)}`)}`);
						lines.push("");
						lines.push(sectionHeading(theme, "Cache & throughput"));
						lines.push(`${paint(theme, "muted", "Cache hit rate")}  ${theme.fg("success", usage.cacheRate !== null ? formatPercent(usage.cacheRate, 1) : "—")}`);
						lines.push(theme.fg("dim", "Cache hit = cache read / (uncached + cache read + cache write)"));
						const rate = usage.lastRate ?? usage.avgRate;
						lines.push(`${paint(theme, "muted", "Last / avg rate")}  ${theme.fg("text", formatRate(usage.lastRate))} / ${theme.fg("text", formatRate(usage.avgRate))}`);
						lines.push(`${paint(theme, "muted", "Peak rate")}       ${theme.fg("text", formatRate(usage.peakRate))}`);
						lines.push(theme.fg("dim", usage.timedReplies > 0 ? `Measured from ${usage.timedReplies} provider-timed replies.` : "Provider timing unavailable; throughput hidden."));
						void rate;
						lines.push("");
						lines.push(`${paint(theme, "muted", "Compactions")}    ${theme.fg("text", String(session.compactions))}`);
						lines.push("");
						lines.push(theme.fg("warning", "Compaction invokes a model and rewrites the active context."));
						lines.push(theme.fg("dim", "Use the sidebar Compact context row or /quiet compact."));
						return lines;
					},
					hints: "↑↓ scroll · Esc close",
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
	};

	const openQuietHelp = async (): Promise<void> => {
		const ctx = liveCtx();
		if (!ctx || ctx.mode !== "tui") return;
		await markOverlay(() =>
			openTextOverlay(
				{
					getTheme: () => getTheme(),
					title: "Pi Quiet",
					subtitle: `${state.config.verbosity} · sidebar ${state.config.sidebarVisible ? "shown" : "hidden"}`,
					getLines: () => {
						const theme = getTheme();
						const rows: Array<[string, string]> = [
							["Ctrl+Shift+I", "show/focus/hide the session inspector"],
							["Ctrl+Shift+V", "cycle verbosity: Quiet → Folded → Full"],
							["Ctrl+O", "native Pi tool expansion (in Full)"],
							["Ctrl+T", "native Pi thinking visibility"],
							["/quiet", "this help"],
							["/quiet status", "summarize UI + context state"],
							["/quiet verbosity quiet|folded|full", "set display verbosity"],
							["/quiet sidebar on|off|focus|toggle", "control the inspector"],
							["/quiet models | thinking", "pickers for configured models / reasoning"],
							["/quiet tools | skills", "toggle tools / insert a skill command"],
							["/quiet diff", "read-only git diff inspector"],
							["/quiet compact", "compact context (invokes a model)"],
							["/tree /fork /clone", "native Pi branch commands"],
						];
						const lines: string[] = [];
						lines.push(theme.fg("accent", "A keyboard-first, fullscreen Pi UI. No new tools or prompt text."));
						lines.push("");
						for (const [key, desc] of rows) {
							lines.push(`${theme.fg("accent", key.padEnd(34))} ${theme.fg("muted", desc)}`);
						}
						lines.push("");
						lines.push(sectionHeading(theme, "Quiet behavior"));
						lines.push(theme.fg("muted", "Quiet hides successful tool chatter; errors and assistant text stay visible."));
						lines.push(theme.fg("muted", "Folded shows one compact line per tool call. Full delegates to Pi's native renderers."));
						lines.push(theme.fg("dim", "The sidebar closes automatically on narrow terminals. Rex manages parallel sessions."));
						return lines;
					},
					hints: "↑↓ scroll · Esc close",
				},
				(factory, options) => ctx.ui.custom(factory, options),
			),
		);
	};

	const compactContext = async (ctx: ExtensionContext, ask = true): Promise<void> => {
		if (!ctx.isIdle()) {
			ctx.ui.notify("Wait for the current run to finish before compacting.", "warning");
			return;
		}
		if (ask) {
			const ok = await ctx.ui.confirm(
				"Compact context?",
				"Compaction invokes a model and rewrites the active context. Continue?",
				{ blockedKind: "question" },
			);
			if (!ok) return;
		}
		ctx.ui.notify("Compacting context (model call)…", "info");
		ctx.compact({
			onComplete: (result) => {
				const live = liveCtx();
				if (live) {
					state.session.compactions += 1;
					refreshSessionData(live);
					changed();
					live.ui.notify(`Compaction complete · ${formatTokens(result.tokensBefore)} tokens before`, "info");
				}
			},
			onError: (error) => {
				liveCtx()?.ui.notify(`Compaction failed: ${error.message}`, "error");
			},
		});
	};

	// ---------------------------------------------------------------------
	// Actions wired into chrome
	// ---------------------------------------------------------------------

	const actions: QuietActions = {
		changed,
		toggleSidebar,
		focusSidebar,
		blurSidebar,
		setSidebarTab: setTab,
		setVerbosity,
		cycleVerbosity: () => setVerbosity(cycleVerbosity(state.config.verbosity)),
		openModelPicker: () => void openModelPicker(),
		openThinkingPicker: () => void openThinkingPicker(),
		openContextDetails: () => void openContextDetails(),
		openDiffInspector: () => void openDiffInspector(),
		openToolDetails: (id) => void openToolDetails(id),
		openToolsPicker: () => void openToolsPicker(),
		openSkillsPicker: () => void openSkillsPicker(),
		compactContext: () => {
			const ctx = liveCtx();
			if (ctx) void compactContext(ctx, true);
		},
		openQuietHelp: () => void openQuietHelp(),
	};

	// ---------------------------------------------------------------------
	// Workspace mounting & lifecycle
	// ---------------------------------------------------------------------

	const mountWorkspace = (tui: TUI): void => {
		workspace?.dispose();
		workspace = undefined;
		topbarComp = new QuietTopBar({
			getState: () => state,
			getTheme: () => getTheme(),
			getCwd: () => liveCtx()?.cwd ?? process.cwd(),
			actions,
		});
		sidebarComp = new QuietSidebar({
			getState: () => state,
			getTheme: () => getTheme(),
			actions,
			getTerminalColumns: () => tui.terminal.columns,
			getTerminalRows: () => tui.terminal.rows,
			getCwd: () => liveCtx()?.cwd ?? process.cwd(),
		});
		workspace = installWorkspace(tui, topbarComp, sidebarComp, (columns) => sidebarWidth(columns));
		if (workspace) {
			state.config.sidebarVisible = state.config.sidebarVisible !== false;
			tui.requestRender();
		}
	};

	const cleanup = (): void => {
		if (gitTimer) {
			clearTimeout(gitTimer);
			gitTimer = undefined;
		}
		gitPending = false;
		if (branchUnsub) {
			try {
				branchUnsub();
			} catch {
				// ignore
			}
			branchUnsub = undefined;
		}
		workspace?.dispose();
		workspace = undefined;
		const ctx = currentCtx;
		if (ctx) {
			safe(() => ctx.ui.setFooter(undefined));
			safe(() => ctx.ui.setHeader(undefined));
			safe(() => ctx.ui.setWidget("pi-quiet:host", undefined));
			safe(() => ctx.ui.setEditorComponent(undefined));
			safe(() => ctx.ui.setWorkingIndicator());
			safe(() => ctx.ui.setHiddenThinkingLabel());
		}
		activeTui = undefined;
		activeEditor = undefined;
		topbarComp = undefined;
		sidebarComp = undefined;
		footerDataRef = undefined;
		currentCtx = undefined;
		cachedTheme = undefined;
		state.overlayOpen = false;
		state.sidebarFocused = false;
		state.sidebarSelected = 0;
		state.sidebarScroll = 0;
	};

	// ---------------------------------------------------------------------
	// Registration
	// ---------------------------------------------------------------------

	pi.registerToolRenderer(
		createToolRenderer({
			getVerbosity: () => state.config.verbosity,
			getCwd: () => liveCtx()?.cwd ?? process.cwd(),
		}),
	);

	pi.registerMarkdownTransformer(
		(markdown, context) => {
			if (context.messageType !== "user" || !markdown.trim()) return markdown;
			return markdown
				.split("\n")
				.map((line) => (line.length > 0 ? `> ${line}` : ">"))
				.join("\n");
		},
		{ messageTypes: ["user"] },
	);

	pi.registerShortcut("ctrl+shift+i", {
		description: "Quiet: show/focus/hide session inspector",
		handler: async (_ctx) => {
			if (state.config.sidebarVisible && !state.sidebarFocused) {
				focusSidebar();
			} else if (state.config.sidebarVisible && state.sidebarFocused) {
				setSidebarVisible(false);
			} else {
				focusSidebar();
			}
		},
	});

	pi.registerShortcut("ctrl+shift+v", {
		description: "Quiet: cycle verbosity (Quiet → Folded → Full)",
		handler: async () => {
			actions.cycleVerbosity();
		},
	});

	pi.registerCommand("quiet", {
		description: "Pi Quiet UI controls",
		handler: async (args, ctx) => {
			currentCtx = ctx;
			const tokens = args.trim().split(/\s+/).filter(Boolean);
			const sub = (tokens[0] ?? "").toLowerCase();
			const arg = tokens.slice(1).join(" ");
			switch (sub) {
				case "":
				case "help":
					await openQuietHelp();
					return;
				case "status": {
					const s = state.session;
					const percent = s.contextUsage?.percent;
					ctx.ui.notify(
						`Quiet: ${state.config.verbosity} · sidebar ${state.config.sidebarVisible ? "on" : "off"} · tab ${state.config.sidebarTab} · ctx ${percent !== null && percent !== undefined ? `${Math.round(percent)}%` : "—"} · cache ${formatPercent(s.usage.cacheRate, 1)}`,
						"info",
					);
					return;
				}
				case "verbosity": {
					const requested = arg.toLowerCase();
					if (!requested) {
						actions.cycleVerbosity();
					} else {
						const normalized = requested === "folded" ? "compact" : requested;
						if (normalized !== "quiet" && normalized !== "compact" && normalized !== "full") {
							ctx.ui.notify("Usage: /quiet verbosity quiet|folded|full", "warning");
							return;
						}
						setVerbosity(normalized);
					}
					ctx.ui.notify(`Verbosity: ${state.config.verbosity}`, "info");
					return;
				}
				case "sidebar": {
					const action = arg.toLowerCase();
					if (action === "on") {
						if (!state.config.sidebarVisible) setSidebarVisible(true);
						ctx.ui.notify("Sidebar shown", "info");
					} else if (action === "off") {
						if (state.config.sidebarVisible) setSidebarVisible(false);
						ctx.ui.notify("Sidebar hidden", "info");
					} else if (action === "focus") {
						focusSidebar();
					} else if (action === "toggle" || !action) {
						toggleSidebar();
					} else {
						ctx.ui.notify("Usage: /quiet sidebar on|off|focus|toggle", "warning");
					}
					return;
				}
				case "models":
					await openModelPicker();
					return;
				case "thinking":
					await openThinkingPicker();
					return;
				case "tools":
					await openToolsPicker();
					return;
				case "skills":
					await openSkillsPicker();
					return;
				case "diff":
					await openDiffInspector();
					return;
				case "compact":
					await compactContext(ctx, true);
					return;
				case "theme": {
					const result = ctx.ui.setTheme("quiet-mocha");
					if (!result.success) ctx.ui.notify(result.error ?? "Could not load quiet-mocha theme", "error");
					else ctx.ui.notify("Theme: quiet-mocha", "info");
					return;
				}
				default:
					ctx.ui.notify(`Unknown /quiet subcommand: ${sub}. Try /quiet help.`, "warning");
			}
		},
	});

	// ---------------------------------------------------------------------
	// Session lifecycle
	// ---------------------------------------------------------------------

	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		cleanup();
		currentCtx = ctx;
		state.session = defaultSession();
		state.toolCalls = [];
		state.git = null;
		state.gitChecked = false;
		state.resources = defaultResources();
		state.overlayOpen = false;
		state.sidebarFocused = false;
		state.sidebarSelected = 0;
		state.sidebarScroll = 0;
		state.revision += 1;
		cachedTheme = ctx.ui.getTheme("quiet-mocha") ?? ctx.ui.theme;

		safe(() => ctx.ui.setHeader(() => ({ render: () => [], invalidate() {} })));
		safe(() =>
			ctx.ui.setFooter((tui, theme, footerData) => {
				activeTui = tui;
				footerDataRef = footerData;
				if (branchUnsub) branchUnsub();
				branchUnsub = footerData.onBranchChange(() => {
					if (state.git) state.git = { ...state.git, branch: footerData.getGitBranch() };
					else scheduleGitRefresh(40);
					changed();
				});
				return new QuietFooter({
					getState: () => state,
					getTheme: () => getTheme(theme),
					getBranch: () => footerData.getGitBranch(),
					actions,
				});
			}),
		);
		safe(() =>
			ctx.ui.setWidget(
				"pi-quiet:host",
				(tui, theme) => {
					activeTui = tui;
					cachedTheme = cachedTheme ?? theme;
					queueMicrotask(() => {
						if (liveCtx()) mountWorkspace(tui);
					});
					return { render: () => [], invalidate() {} };
				},
				{ placement: "belowEditor" },
			),
		);
		safe(() =>
			ctx.ui.setEditorComponent((tui, theme, keybindings) => {
				const editor = new QuietEditor(tui, theme, keybindings, {
					getState: () => state,
					getTheme: () => getTheme(),
				});
				activeEditor = editor;
				return editor;
			}),
		);
		safe(() =>
			ctx.ui.setWorkingIndicator({
				frames: [getTheme().fg("accent", "✳"), getTheme().fg("dim", "·")],
				intervalMs: 150,
			}),
		);
		safe(() => ctx.ui.setHiddenThinkingLabel("Thinking…"));

		refreshResources(ctx);
		refreshSessionData(ctx);
		changed(false);
		queueMicrotask(() => {
			if (!liveCtx()) return;
			changed();
			void refreshGitNow();
		});
		if (configWarning) {
			const warning = configWarning;
			configWarning = undefined;
			ctx.ui.notify(warning, "warning");
		}
	});

	pi.on("session_shutdown", async () => {
		cleanup();
	});

	// ---------------------------------------------------------------------
	// Agent / tool events
	// ---------------------------------------------------------------------

	pi.on("agent_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		currentCtx = ctx;
		state.session.working = true;
		state.session.runStartedAt = Date.now();
		state.session.turnStartedAt = Date.now();
		state.session.lastError = undefined;
		changed();
	});

	pi.on("turn_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		state.session.turnStartedAt = Date.now();
	});

	pi.on("turn_end", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		const started = state.session.turnStartedAt;
		state.session.lastTurnMs = started !== undefined ? Date.now() - started : undefined;
		state.session.turnStartedAt = undefined;
		refreshSessionData(ctx);
		changed();
	});

	pi.on("agent_settled", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		currentCtx = ctx;
		state.session.working = false;
		state.session.turnStartedAt = undefined;
		refreshSessionData(ctx);
		changed();
		scheduleGitRefresh();
	});

	pi.on("message_end", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		refreshSessionData(ctx);
		changed();
	});

	pi.on("tool_execution_start", async (event, ctx) => {
		if (ctx.mode !== "tui") return;
		const args = event.args ?? {};
		const run = {
			id: event.toolCallId,
			name: event.toolName,
			argsSummary: argsSummary(event.toolName, args, ctx.cwd),
			args,
			startedAt: Date.now(),
			isPartial: true,
			parentToolCallId: event.parentToolCallId,
		};
		state.toolCalls = [...state.toolCalls.filter((item) => item.id !== event.toolCallId), run].slice(-40);
		changed();
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		if (ctx.mode !== "tui") return;
		const now = Date.now();
		const index = state.toolCalls.findIndex((item) => item.id === event.toolCallId);
		const existing = index >= 0 ? state.toolCalls[index] : undefined;
		const args = existing?.args ?? {};
		const durationMs = event.durationMs ?? (existing ? now - existing.startedAt : undefined);
		const result = event.result as { content?: Array<{ type?: string; text?: string }>; details?: Record<string, unknown> } | undefined;
		const resultTextValue = resultText(result).slice(0, 6000);
		const run = {
			id: event.toolCallId,
			name: event.toolName,
			argsSummary: existing?.argsSummary ?? argsSummary(event.toolName, args, ctx.cwd),
			args: existing?.args ?? args,
			startedAt: existing?.startedAt ?? now,
			endedAt: now,
			durationMs,
			isPartial: false,
			isError: event.isError,
			resultSummary: resultSummary(event.toolName, existing?.args ?? args, result ? { ...result, isError: event.isError } : { isError: event.isError }, ctx.cwd),
			resultText: resultTextValue,
			parentToolCallId: event.parentToolCallId,
		};
		if (index >= 0) state.toolCalls[index] = run;
		else state.toolCalls = [...state.toolCalls, run].slice(-40);
		changed();
		scheduleGitRefresh();
	});

	pi.on("model_select", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		refreshSessionData(ctx);
		refreshResources(ctx);
		changed();
	});

	pi.on("thinking_level_select", async (event, ctx) => {
		if (ctx.mode !== "tui") return;
		state.session.thinkingLevel = event.level;
		changed();
	});

	pi.on("session_compact", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		refreshSessionData(ctx);
		changed();
	});

	pi.on("session_tree", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		state.toolCalls = [];
		refreshSessionData(ctx);
		changed();
	});

	pi.on("resources_discover", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		queueMicrotask(() => {
			const live = liveCtx();
			if (!live) return;
			refreshResources(live);
			changed();
		});
	});

	pi.on("session_info_changed", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		refreshSessionData(ctx);
		changed();
	});

}
