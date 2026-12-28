import type { Theme, ToolRendererResolver, ToolRenderers, ToolRenderResultOptions } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import { formatDuration, type Verbosity } from "./metrics.ts";
import type { ToolResultLike } from "./tool-summary.ts";
import { argsSummary, displayToolName, errorSummary, resultSummary, resultText } from "./tool-summary.ts";

type ToolRenderContext = Parameters<NonNullable<ToolRenderers["renderCall"]>>[2];

export interface ToolViewDeps {
	getVerbosity(): Verbosity;
	getCwd(): string;
}

interface NativeState {
	call?: Component;
	result?: Component;
}

interface NativeContextState extends Record<string, unknown> {
	__quietNative?: NativeState;
}

function fit(text: string, width: number): string {
	return truncateToWidth(text, Math.max(0, width), "…");
}

function pad(text: string, width: number): string {
	const clipped = fit(text, width);
	return clipped + " ".repeat(Math.max(0, width - visibleWidth(clipped)));
}

abstract class QuietToolPart implements Component {
	protected nativeComponent: Component | undefined;
	protected nativeReady = false;

	abstract get slot(): "call" | "result";

	abstract render(width: number): string[];

	invalidate(): void {
		this.nativeReady = false;
		this.nativeComponent = undefined;
	}
}

class QuietCallPart extends QuietToolPart {
	constructor(
		readonly deps: ToolViewDeps,
		public toolName: string,
		public args: unknown,
		public theme: Theme,
		public context: ToolRenderContext,
		public native: ToolRenderers | undefined,
	) {
		super();
	}

	get slot(): "call" {
		return "call";
	}

	update(toolName: string, args: unknown, theme: Theme, context: ToolRenderContext, native: ToolRenderers | undefined): void {
		this.toolName = toolName;
		this.args = args;
		this.theme = theme;
		this.context = context;
		this.native = native;
		this.nativeReady = false;
		this.nativeComponent = undefined;
	}

	private ensureNative(): Component | undefined {
		if (this.nativeReady) return this.nativeComponent;
		this.nativeReady = true;
		const renderer = this.native?.renderCall;
		if (!renderer) return undefined;
		try {
			const state = this.context.state as NativeContextState;
			const nativeState = (state.__quietNative ??= {});
			const nativeContext: ToolRenderContext = {
				...this.context,
				lastComponent: nativeState.call,
				invalidate: () => {
					nativeState.call = undefined;
					this.nativeReady = false;
					this.nativeComponent = undefined;
					this.context.invalidate();
				},
			};
			const component = renderer(this.args as never, this.theme, nativeContext);
			nativeState.call = component;
			this.nativeComponent = component;
			return component;
		} catch {
			return undefined;
		}
	}

	render(width: number): string[] {
		const verbosity = this.deps.getVerbosity();
		if (verbosity === "full") {
			const native = this.ensureNative();
			if (native) return [...native.render(width)];
			return [pad(`${this.theme.fg("accent", "▸")} ${this.theme.fg("muted", this.toolName)} ${this.theme.fg("dim", JSON.stringify(this.args ?? {}))}`, width)];
		}
		if (verbosity === "quiet") return [];
		const summary = argsSummary(this.toolName, this.args, this.deps.getCwd());
		const name = this.theme.fg("accent", `▸ ${displayToolName(this.toolName)}`);
		const detail = summary ? ` ${this.theme.fg("muted", summary)}` : "";
		return [pad(`${name}${detail}`, width)];
	}
}

class QuietResultPart extends QuietToolPart {
	constructor(
		readonly deps: ToolViewDeps,
		public toolName: string,
		public args: unknown,
		public result: ToolResultLike,
		public options: ToolRenderResultOptions,
		public theme: Theme,
		public context: ToolRenderContext,
		public native: ToolRenderers | undefined,
	) {
		super();
	}

	get slot(): "result" {
		return "result";
	}

	update(toolName: string, args: unknown, result: ToolResultLike, options: ToolRenderResultOptions, theme: Theme, context: ToolRenderContext, native: ToolRenderers | undefined): void {
		this.toolName = toolName;
		this.args = args;
		this.result = result;
		this.options = options;
		this.theme = theme;
		this.context = context;
		this.native = native;
		this.nativeReady = false;
		this.nativeComponent = undefined;
	}

	private ensureNative(): Component | undefined {
		if (this.nativeReady) return this.nativeComponent;
		this.nativeReady = true;
		const renderer = this.native?.renderResult;
		if (!renderer) return undefined;
		try {
			const state = this.context.state as NativeContextState;
			const nativeState = (state.__quietNative ??= {});
			const nativeContext: ToolRenderContext = {
				...this.context,
				lastComponent: nativeState.result,
				invalidate: () => {
					nativeState.result = undefined;
					this.nativeReady = false;
					this.nativeComponent = undefined;
					this.context.invalidate();
				},
			};
			const component = renderer(this.result as never, this.options, this.theme, nativeContext);
			nativeState.result = component;
			this.nativeComponent = component;
			return component;
		} catch {
			return undefined;
		}
	}

	render(width: number): string[] {
		const verbosity = this.deps.getVerbosity();
		const isError = this.result.isError === true || this.context.isError === true;
		const isPartial = this.options.isPartial;
		if (verbosity === "full") {
			const native = this.ensureNative();
			if (native) return [...native.render(width)];
			return this.renderFallbackFull(width, isError);
		}
		if (isError) {
			const error = errorSummary(this.result);
			const name = this.theme.fg("error", `✗ ${displayToolName(this.toolName)}`);
			return [pad(`${name} ${this.theme.fg("error", error)}`, width)];
		}
		if (verbosity === "quiet") return [];
		if (isPartial) {
			return [pad(`  ${this.theme.fg("dim", `… running ${displayToolName(this.toolName)}`)}`, width)];
		}
		const summary = resultSummary(this.toolName, this.args, { ...this.result, isError }, this.deps.getCwd());
		const duration = this.context.durationMs !== undefined ? ` · ${formatDuration(this.context.durationMs)}` : "";
		return [pad(`  ${this.theme.fg("success", "✓")} ${this.theme.fg("muted", summary)}${this.theme.fg("dim", duration)}`, width)];
	}

	private renderFallbackFull(width: number, isError: boolean): string[] {
		const lines: string[] = [];
		const header = `${this.theme.fg(isError ? "error" : "success", isError ? "✗" : "✓")} ${this.theme.fg("text", displayToolName(this.toolName))}`;
		lines.push(pad(header, width));
		const argsText = JSON.stringify(this.args ?? {}, null, 2);
		if (argsText && argsText !== "{}") {
			for (const line of argsText.split("\n").slice(0, 20)) lines.push(pad(`  ${this.theme.fg("dim", line)}`, width));
		}
		const output = resultText(this.result).trim();
		if (output) {
			for (const line of output.split("\n").slice(0, 200)) lines.push(pad(this.theme.fg(isError ? "error" : "toolOutput", line), width));
		}
		return lines;
	}
}

export function createToolRenderer(deps: ToolViewDeps): ToolRendererResolver {
	return (toolName, next): ToolRenderers | undefined => {
		const native = next();
		return {
			renderShell: "self",
			renderCall(args, theme, context) {
				const previous = context.lastComponent;
				if (previous instanceof QuietCallPart && previous.deps === deps) {
					previous.update(toolName, args, theme, context, native);
					return previous;
				}
				return new QuietCallPart(deps, toolName, args, theme, context, native);
			},
			renderResult(result, options, theme, context) {
				const previous = context.lastComponent;
				const coerced = result as unknown as ToolResultLike;
				if (previous instanceof QuietResultPart && previous.deps === deps) {
					previous.update(toolName, context.args, coerced, options, theme, context, native);
					return previous;
				}
				return new QuietResultPart(deps, toolName, context.args, coerced, options, theme, context, native);
			},
		};
	};
}
