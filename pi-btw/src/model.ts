/** Runs one streaming side-conversation turn with read-only repo tools. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AssistantMessage, Message, ModelThinkingLevel, Tool, ToolCall } from "@earendil-works/pi-ai";
import { createReadOnlyTools, getAgentDir, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { BtwMode, BtwToolCall } from "./api.ts";
import { parseModel } from "./parse-model.ts";

const MAX_STEPS = 12;
const TIMEOUT_MS = 180_000;
const MAX_TOOL_OUTPUT = 16_000;

interface BtwConfig {
	model?: string;
	tools?: boolean;
}

export interface TurnRequest {
	mode: BtwMode;
	contextSnapshot: string;
	messages: Message[];
	signal: AbortSignal;
	onModel: (label: string) => void;
	onText: (text: string) => void;
	onThinking: (thinking: string) => void;
	onToolStart: (call: BtwToolCall) => void;
	onToolEnd: (id: string, output: string, isError: boolean) => void;
}

export interface TurnResult {
	messages: Message[];
	text: string;
	thinking: string;
	tokens: number;
	aborted: boolean;
}

function readConfig(): BtwConfig {
	const file = join(getAgentDir(), "pi-btw.json");
	if (!existsSync(file)) return {};
	try {
		return JSON.parse(readFileSync(file, "utf8")) as BtwConfig;
	} catch {
		return {};
	}
}

function resolveModel(ctx: ExtensionContext, config: BtwConfig) {
	if (config.model) {
		const { provider, id, thinking } = parseModel(config.model);
		const model = ctx.modelRegistry.find(provider, id);
		if (!model) throw new Error(`Model unavailable: ${provider}/${id}`);
		return { model, thinking };
	}
	const model = ctx.model ?? ctx.modelRegistry.getAvailable()[0];
	if (!model) throw new Error("No model selected or available.");
	return { model, thinking: ctx.thinkingLevel ?? "off" };
}

export function buildSystemPrompt(mode: BtwMode, cwd: string, contextSnapshot: string, hasTools: boolean): string {
	const lines = [
		"You are answering a side question ('by the way') alongside the user's main coding session.",
		`Working directory: ${cwd}`,
		hasTools
			? "You have read-only tools (read, grep, find, ls) to inspect files when needed. Do not claim to have edited files or run shell commands."
			: "Answer directly without invoking tools.",
		"Be concise, direct, and accurate. The user may ask follow-up questions in this side thread.",
	];
	if (mode === "context" && contextSnapshot.trim()) {
		lines.push(
			"",
			"Snapshot of the user's main session (read-only context — do not assume anything was modified after this snapshot):",
			"<<<MAIN_SESSION>>>",
			contextSnapshot,
			"<<<END_MAIN_SESSION>>>",
		);
	}
	return lines.join("\n");
}

export async function runBtwTurn(ctx: ExtensionContext, request: TurnRequest): Promise<TurnResult> {
	const config = readConfig();
	const { model, thinking } = resolveModel(ctx, config);
	const useTools = config.tools !== false;
	const readOnly = useTools ? createReadOnlyTools(ctx.cwd) : [];
	const toolDefs: Tool[] | undefined = readOnly.length
		? readOnly.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }))
		: undefined;
	const toolByName = new Map(readOnly.map((t) => [t.name, t]));

	request.onModel(`${model.provider}/${model.id}`);

	const systemPrompt = buildSystemPrompt(request.mode, ctx.cwd, request.contextSnapshot, useTools);
	const reasoning = thinking === "off" ? undefined : (thinking as Exclude<ModelThinkingLevel, "off">);
	const sessionId = ctx.sessionManager.getSessionId();
	const working: Message[] = [...request.messages];

	let fullText = "";
	let fullThinking = "";
	let totalTokens = 0;

	for (let step = 0; step < MAX_STEPS; step++) {
		if (request.signal.aborted) {
			return { messages: working, text: fullText, thinking: fullThinking, tokens: totalTokens, aborted: true };
		}

		const stepPrefixText = fullText ? `${fullText}\n\n` : "";
		const stepPrefixThinking = fullThinking ? `${fullThinking}\n\n` : "";
		let stepText = "";
		let stepThinking = "";

		const stepSignal = AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT_MS)]);
		const stream = ctx.modelRegistry.streamSimple(
			model,
			{ systemPrompt, messages: working, ...(toolDefs ? { tools: toolDefs } : {}) },
			{ reasoning, sessionId, signal: stepSignal },
		);

		for await (const event of stream) {
			if (event.type === "text_delta") {
				stepText += event.delta;
				request.onText(stepPrefixText + stepText);
			} else if (event.type === "thinking_delta") {
				stepThinking += event.delta;
				request.onThinking(stepPrefixThinking + stepThinking);
			}
		}

		const reply: AssistantMessage = await stream.result();
		totalTokens += reply.usage?.totalTokens ?? 0;

		if (reply.stopReason === "aborted") {
			if (!request.signal.aborted) {
				throw new Error("Request timed out");
			}
			fullText = stepText ? stepPrefixText + stepText : fullText;
			fullThinking = stepThinking ? stepPrefixThinking + stepThinking : fullThinking;
			return { messages: working, text: fullText, thinking: fullThinking, tokens: totalTokens, aborted: true };
		}

		if (reply.stopReason === "error") {
			throw new Error(readable(reply.errorMessage));
		}

		const replyText = reply.content
			.flatMap((block) => (block.type === "text" ? [block.text] : []))
			.join("")
			.trim();
		const replyThinking = reply.content
			.flatMap((block) => (block.type === "thinking" ? [block.thinking] : []))
			.join("")
			.trim();

		if (replyText) {
			fullText = stepPrefixText + replyText;
			request.onText(fullText);
		}
		if (replyThinking) {
			fullThinking = stepPrefixThinking + replyThinking;
			request.onThinking(fullThinking);
		}

		working.push(reply);

		const toolCalls = reply.content.filter((block): block is ToolCall => block.type === "toolCall");
		if (reply.stopReason !== "toolUse" || !toolCalls.length) {
			return { messages: working, text: fullText, thinking: fullThinking, tokens: totalTokens, aborted: false };
		}

		for (const call of toolCalls) {
			if (request.signal.aborted) {
				return { messages: working, text: fullText, thinking: fullThinking, tokens: totalTokens, aborted: true };
			}
			const args = (call.arguments ?? {}) as Record<string, unknown>;
			request.onToolStart({ id: call.id, name: call.name, arguments: args, status: "running" });

			const tool = toolByName.get(call.name);
			let output = "";
			let isError = false;
			if (!tool) {
				output = `Tool "${call.name}" is not available in /btw (read-only mode).`;
				isError = true;
			} else {
				try {
					const result = await tool.execute(call.id, args as never, request.signal);
					output = result.content
						.flatMap((block) => (block.type === "text" ? [block.text] : []))
						.join("\n");
				} catch (error) {
					if (request.signal.aborted) {
						request.onToolEnd(call.id, "Stopped.", true);
						return { messages: working, text: fullText, thinking: fullThinking, tokens: totalTokens, aborted: true };
					}
					output = error instanceof Error ? error.message : String(error);
					isError = true;
				}
			}

			const clipped = output.length > MAX_TOOL_OUTPUT ? `${output.slice(0, MAX_TOOL_OUTPUT - 3)}...` : output;
			request.onToolEnd(call.id, clipped, isError);
			working.push({
				role: "toolResult",
				toolCallId: call.id,
				toolName: call.name,
				content: [{ type: "text", text: clipped || "(no output)" }],
				isError,
				timestamp: Date.now(),
			});
		}
	}

	return { messages: working, text: fullText, thinking: fullThinking, tokens: totalTokens, aborted: false };
}

function readable(error = "Unknown error"): string {
	const [, message] = /"message":\s*("(?:[^"\\]|\\.)*")/.exec(error) ?? [];
	return message ? (JSON.parse(message) as string) : error;
}
