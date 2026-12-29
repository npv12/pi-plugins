/** What the agent did since the last recap, as text for the recap model. Tool outputs are left out. */

const TOTAL = 24_000;
/** Kept from the start when the whole is cut: that is where the request sits. */
const HEAD = 4_000;
const BLOCK = 4_000;
const USER = 2_000;

/** The parts of Pi's session entries used here. */
export interface Entry {
	type: string;
	id: string;
	message?: { role: string; content?: unknown };
	/** On compactions. */
	summary?: string;
}

interface Block {
	type: string;
	text?: string;
	thinking?: string;
	name?: string;
	arguments?: unknown;
}

export interface Transcript {
	text: string;
	/** The last entry it covers. The next one starts after it. */
	through: string;
}

/** `entries` run from the start of the session. Undefined when nothing happened after `after`. */
export function transcriptOf(entries: readonly Entry[], after?: string): Transcript | undefined {
	const start = after === undefined ? 0 : entries.findIndex(({ id }) => id === after) + 1;
	const lines: string[] = [];
	let through = "";
	for (const entry of entries.slice(start)) {
		const own = linesOf(entry);
		if (!own.length) continue;
		lines.push(...own);
		through = entry.id;
	}
	if (!through) return undefined;
	const text = lines.join("\n\n");
	return { text: text.length > TOTAL ? `${text.slice(0, HEAD)}...${text.slice(-(TOTAL - HEAD - 3))}` : text, through };
}

/** How much the agent wrote, thinking included. Counts toward the next recap. */
export function outputLength(message: { role: string; content?: unknown }): number {
	if (message.role !== "assistant") return 0;
	return blocksOf(message.content).reduce((sum, { type, text = "", thinking = "" }) => sum + (type === "text" ? text.length : type === "thinking" ? thinking.length : 0), 0);
}

function linesOf({ type, message, summary }: Entry): string[] {
	if (type === "compaction") return line("Summary of earlier work", summary, USER);
	if (type !== "message") return [];
	const blocks = blocksOf(message?.content);
	if (message?.role === "user") return line("User", withoutSkill(blocks.map(({ text = "" }) => text).join("\n")), USER);
	if (message?.role !== "assistant") return [];
	return blocks.flatMap((block) => {
		if (block.type === "text") return line("Assistant", block.text, BLOCK);
		if (block.type === "thinking") return line("Thinking", block.thinking, BLOCK);
		return block.type === "toolCall" ? line("Tool input", `${block.name}: ${JSON.stringify(block.arguments)}`, BLOCK) : [];
	});
}

/** Pi puts the text of a skill you invoke in front of your message. Only its name says something here. */
const withoutSkill = (text: string): string => text.replace(/^<skill name="([^"]+)"[^>]*>[\s\S]*?\n<\/skill>/, "/skill:$1");

const line = (label: string, text = "", max: number): string[] => (text.trim() ? [`${label}: ${clip(text.trim(), max)}`] : []);

const blocksOf = (content: unknown): Block[] => (typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : []);

export const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 3)}...`);
