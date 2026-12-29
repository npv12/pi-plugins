/** What other extensions get. */
export interface Context {
	usage: Usage;
	/** How often the conversation was compacted. */
	compactions: number;
	/** Paths of AGENTS.md and similar files the model was given. Ask `context:rpc:instruction` for the text of one. */
	instructions: string[];
	/** Skills that were loaded, by you or the agent. */
	skills: string[];
}

export interface Usage {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
	/** Cache reads over all inbound tokens; null when the provider reports no cache activity. */
	cacheRate: number | null;
	/** Output tokens per second of the latest timed reply. */
	rate: number | null;
}

export type Kind = "system" | "instructions" | "skills" | "tools" | "user" | "replies" | "thinking" | "calls" | "results" | "summaries" | "extensions";

/** One kind of content in the context window. */
export interface Part {
	kind: Kind;
	tokens: number;
	/** Largest first. */
	pieces: Piece[];
}

export interface Piece {
	/** A section, a file, the first line, or a tool's own name. */
	name: string;
	/** Set on calls and results, for a better name than the tool's. */
	call?: { name: string; args: Record<string, unknown> };
	text: string;
	/** Estimated from length, then scaled to the total the provider reported. */
	tokens: number;
}
