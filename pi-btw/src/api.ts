/** What other extensions get. */
export type BtwMode = "context" | "tangent";

export interface Btw {
	/** "context" includes a snapshot of the main session; "tangent" is contextless. */
	mode: BtwMode;
	status: "idle" | "running" | "error";
	/** The model answering, once chosen. */
	model?: string;
	/** Messages in the current side conversation, oldest first. */
	messages: BtwMessage[];
	/** Why the last turn failed, if it did. */
	problem?: string;
	/** Cumulative tokens used across turns in this side thread. */
	tokens: number;
	/** When the current or most recent turn started. */
	startedAt?: number;
}

export interface BtwToolCall {
	id: string;
	name: string;
	arguments: Record<string, unknown>;
	status: "running" | "done" | "error";
	output?: string;
}

export interface BtwMessage {
	role: "user" | "assistant";
	text: string;
	thinking?: string;
	tools?: BtwToolCall[];
	at: number;
}
