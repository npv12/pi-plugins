/**
 * What fills the context window, by kind, down to the text itself.
 * Sizes are estimated from length, the way Pi does it, then scaled to the total the provider reported.
 */
import type { Kind, Part, Piece } from "./api.ts";
import { instructionFiles } from "./instructions.ts";

const KINDS: readonly Kind[] = ["system", "instructions", "skills", "tools", "user", "replies", "thinking", "calls", "results", "summaries", "extensions"];

export interface Sources {
	cwd: string;
	systemPrompt: string;
	/** Only those that are declared to the model. */
	tools: ReadonlyArray<{ name: string; description: string; parameters: unknown }>;
	messages: readonly unknown[];
	/** The provider's own count, when there is one. */
	reported?: number | null;
}

interface Block {
	type: string;
	text?: string;
	thinking?: string;
	id?: string;
	name?: string;
	arguments?: Record<string, unknown>;
}

interface Message {
	role: string;
	content?: string | Block[];
	toolCallId?: string;
	toolName?: string;
	command?: string;
	output?: string;
	summary?: string;
	customType?: string;
	excludeFromContext?: boolean;
}

const CHARS_PER_TOKEN = 4;
const IMAGE_CHARS = 4800;

export function contextParts(sources: Sources): Part[] {
	const pieces = new Map<Kind, Piece[]>();
	const add: Add = (kind, name, text, { images = 0, call } = {}) => {
		if (!text.trim() && !images) return;
		const piece = { name, call, text: text.trim() || "Image", tokens: (text.length + images * IMAGE_CHARS) / CHARS_PER_TOKEN };
		pieces.set(kind, [...(pieces.get(kind) ?? []), piece]);
	};
	addPrompt(sources, add);
	for (const { name, description, parameters } of sources.tools) add("tools", name, `${description}\n\n${JSON.stringify(parameters, null, 1)}`);
	addMessages(sources, add);

	const estimated = [...pieces.values()].flat().reduce((sum, { tokens }) => sum + tokens, 0);
	const scale = sources.reported && estimated ? sources.reported / estimated : 1;
	return KINDS.flatMap((kind) => {
		const own = pieces.get(kind)?.map((piece) => ({ ...piece, tokens: piece.tokens * scale }));
		if (!own) return [];
		own.sort((a, b) => b.tokens - a.tokens);
		return [{ kind, tokens: own.reduce((sum, { tokens }) => sum + tokens, 0), pieces: own }];
	});
}

type Add = (kind: Kind, name: string, text: string, more?: { images?: number; call?: Piece["call"] }) => void;

/** Pi wraps each section of its prompt in a tag. Whatever is outside them is the introduction. */
function addPrompt({ systemPrompt, cwd }: Sources, add: Add): void {
	const introduction = systemPrompt.replace(/^<([a-z][\w-]*)>\n([\s\S]*?)\n<\/\1>$/gm, (_all, section: string, body: string) => {
		if (section === "project_context") for (const { path, content } of instructionFiles(body, cwd)) add("instructions", path, content);
		else if (section === "skills") addSkills(body, add);
		else add("system", section.replaceAll("_", " "), body);
		return "";
	});
	add("system", "introduction", introduction);
}

function addSkills(body: string, add: Add): void {
	const rest = body.replace(/<skill>([\s\S]*?)<\/skill>/g, (_all, skill: string) => {
		add("skills", /<name>(.*?)<\/name>/.exec(skill)?.[1] ?? "skill", skill.replace(/^\s+/gm, ""));
		return "";
	});
	add("skills", "how to use skills", rest.replace(/\s*<\/?available_skills>/g, ""));
}

function addMessages({ messages, cwd }: Sources, add: Add): void {
	const calls = new Map<string, NonNullable<Piece["call"]>>();
	for (const message of messages as readonly Message[]) {
		const blocks: Block[] = typeof message.content === "string" ? [{ type: "text", text: message.content }] : (message.content ?? []);
		const text = blocks.flatMap((block) => (block.type === "text" && block.text ? [block.text] : [])).join("\n");
		const images = blocks.filter(({ type }) => type === "image").length;
		if (message.role === "user") add("user", firstLine(text), text, { images });
		else if (message.role === "assistant") {
			add("replies", firstLine(text), text);
			for (const { type, thinking = "", id = "", name = "", arguments: args = {} } of blocks) {
				if (type === "thinking") add("thinking", firstLine(thinking), thinking);
				if (type !== "toolCall") continue;
				calls.set(id, { name, args });
				add("calls", name, JSON.stringify(args, null, 1), { call: { name, args } });
			}
		} else if (message.role === "toolResult") {
			const call = calls.get(message.toolCallId ?? "");
			add("results", call?.name ?? message.toolName ?? "tool", text, { images, call });
		} else if (message.role === "bashExecution" && !message.excludeFromContext) add("user", `! ${firstLine(message.command ?? "")}`, `${message.command}\n${message.output}`);
		else if (message.role === "compactionSummary") add("summaries", "earlier conversation", message.summary ?? "");
		else if (message.role === "branchSummary") add("summaries", "another branch", message.summary ?? "");
		else if (message.role === "custom") add("extensions", message.customType ?? "message", text, { images });
	}
}

const firstLine = (text: string): string => text.trim().split("\n")[0] || "image";
