/** Compact snapshot of the main session for context-aware side questions. */

const TOTAL = 40_000;
const HEAD = 6_000;
const BLOCK = 4_000;
const USER = 3_000;
const TOOL_OUTPUT = 1_200;

export interface Entry {
	type: string;
	id: string;
	message?: { role: string; content?: unknown; toolName?: string; isError?: boolean };
	summary?: string;
}

interface Block {
	type: string;
	text?: string;
	name?: string;
	arguments?: unknown;
}

/** Formats the main branch into readable context. Empty string when the session has nothing yet. */
export function snapshotOf(entries: readonly Entry[]): string {
	const lines: string[] = [];
	for (const entry of entries) {
		const own = linesOf(entry);
		if (own.length) lines.push(...own);
	}
	if (!lines.length) return "";
	const text = lines.join("\n\n");
	return text.length > TOTAL ? `${text.slice(0, HEAD)}\n...\n${text.slice(-(TOTAL - HEAD - 5))}` : text;
}

function linesOf({ type, message, summary }: Entry): string[] {
	if (type === "compaction") return line("Summary of earlier work", summary, USER);
	if (type !== "message" || !message) return [];
	const blocks = blocksOf(message.content);
	if (message.role === "user") {
		return line("User", withoutSkill(blocks.map(({ text = "" }) => text).join("\n")), USER);
	}
	if (message.role === "toolResult") {
		const label = message.toolName ? `Tool result (${message.toolName}${message.isError ? ", error" : ""})` : "Tool result";
		return line(label, blocks.map(({ text = "" }) => text).join("\n"), TOOL_OUTPUT);
	}
	if (message.role !== "assistant") return [];
	return blocks.flatMap((block) => {
		if (block.type === "text") return line("Assistant", block.text, BLOCK);
		if (block.type === "toolCall") return line("Tool call", `${block.name}: ${JSON.stringify(block.arguments)}`, BLOCK);
		return [];
	});
}

const withoutSkill = (text: string): string => text.replace(/^<skill name="([^"]+)"[^>]*>[\s\S]*?\n<\/skill>/, "/skill:$1");

const line = (label: string, text = "", max: number): string[] => (text.trim() ? [`${label}: ${clip(text.trim(), max)}`] : []);

const blocksOf = (content: unknown): Block[] => (typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : []);

export const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 3)}...`);
