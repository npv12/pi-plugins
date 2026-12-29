/** The model that writes recaps, apart from the one you work with. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { retryAssistantCall, type AssistantMessage, type ModelThinkingLevel } from "@earendil-works/pi-ai";
import { getAgentDir, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { parseModel } from "./parse-model.ts";

const DEFAULT = "opencode-go/hy4-flash#none";
const TIMEOUT = 60_000;
const RETRIES = { enabled: true, maxRetries: 3, baseDelayMs: 1_000 };

/** `{ "model": "provider/id#thinking" }`, read each time so a change needs no reload. */
function chosen(): string {
	const file = join(getAgentDir(), "pi-recap.json");
	if (!existsSync(file)) return DEFAULT;
	return (JSON.parse(readFileSync(file, "utf8")) as { model?: string }).model || DEFAULT;
}

export async function askModel({ modelRegistry, sessionManager }: ExtensionContext, prompt: string, signal: AbortSignal): Promise<string> {
	const { provider, id, thinking } = parseModel(chosen());
	const model = modelRegistry.find(provider, id);
	if (!model) throw new Error(`Model unavailable: ${provider}/${id}`);
	const reasoning = thinking === "off" ? undefined : (thinking as Exclude<ModelThinkingLevel, "off">);
	const context = { messages: [{ role: "user" as const, content: prompt, timestamp: Date.now() }] };

	let attempts = 0;
	const reply = await retryAssistantCall(async (): Promise<AssistantMessage> => {
		attempts++;
		const message = await modelRegistry.streamSimple(model, context, {
			reasoning,
			sessionId: sessionManager.getSessionId(), // OpenCode Go refuses requests without one.
			signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]),
		}).result();
		// Our own time limit looks like a cancellation, which is never retried.
		return message.stopReason === "aborted" && !signal.aborted ? { ...message, stopReason: "error", errorMessage: "Request timed out" } : message;
	}, RETRIES, signal);
	if (reply.stopReason === "error" || reply.stopReason === "aborted") {
		throw new Error(`${attempts > 1 ? `Failed after ${attempts} attempts: ` : ""}${readable(reply.errorMessage)}`);
	}
	return reply.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
}

/** Providers often answer with JSON. Its message says it all. */
function readable(error = "Unknown error"): string {
	const [, message] = /"message":\s*("(?:[^"\\]|\\.)*")/.exec(error) ?? [];
	return message ? (JSON.parse(message) as string) : error;
}
