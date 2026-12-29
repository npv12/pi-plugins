/** State machine for one side conversation with multi-turn follow-ups. */
import type { Message } from "@earendil-works/pi-ai";
import type { Btw, BtwMessage, BtwMode, BtwToolCall } from "./api.ts";
import type { TurnRequest, TurnResult } from "./model.ts";
import { snapshotOf, type Entry } from "./transcript.ts";

const STREAM_THROTTLE_MS = 50;

export interface SavedBtw {
	mode: BtwMode;
	model?: string;
	messages: BtwMessage[];
	tokens: number;
	contextSnapshot?: string;
}

export interface ThreadDeps {
	entries: () => readonly Entry[];
	runTurn: (request: TurnRequest) => Promise<TurnResult>;
	save: (saved: SavedBtw) => void;
	changed: (btw: Btw) => void;
	now?: () => number;
}

export interface AskOptions {
	mode?: BtwMode;
	fresh?: boolean;
}

export class BtwThread {
	private readonly deps: ThreadDeps;
	private readonly now: () => number;
	private mode: BtwMode = "context";
	private status: Btw["status"] = "idle";
	private model?: string;
	private messages: BtwMessage[] = [];
	private llmMessages: Message[] = [];
	private contextSnapshot?: string;
	private problem?: string;
	private tokens = 0;
	private startedAt?: number;
	private controller?: AbortController;
	private runSeq = 0;
	private throttle?: ReturnType<typeof setTimeout>;
	private dirty = false;

	constructor(deps: ThreadDeps, saved?: SavedBtw) {
		this.deps = deps;
		this.now = deps.now ?? Date.now;
		if (saved) {
			this.mode = saved.mode;
			this.model = saved.model;
			this.messages = saved.messages.map(cloneMessage);
			this.tokens = saved.tokens;
			this.contextSnapshot = saved.contextSnapshot;
			this.llmMessages = rehydrateLlm(saved.messages);
		}
	}

	get state(): Btw {
		return {
			mode: this.mode,
			status: this.status,
			model: this.model,
			messages: this.messages.map(cloneMessage),
			problem: this.problem,
			tokens: this.tokens,
			startedAt: this.startedAt,
		};
	}

	ask(rawText: string, options: AskOptions = {}): Btw {
		const text = rawText.trim();
		if (!text) throw new Error("Enter a question.");
		if (options.fresh) {
			this.reset(options.mode ?? this.mode, false);
		} else {
			if (this.status === "running") {
				throw new Error("Still answering. Press Ctrl+X to stop first.");
			}
			if (options.mode && options.mode !== this.mode && this.messages.length === 0) {
				this.mode = options.mode;
			}
		}

		if (this.mode === "context" && this.contextSnapshot === undefined) {
			this.contextSnapshot = snapshotOf(this.deps.entries());
		}

		const at = this.now();
		this.messages.push({ role: "user", text, at });
		this.llmMessages.push({ role: "user", content: text, timestamp: at });

		const assistant: BtwMessage = { role: "assistant", text: "", at };
		this.messages.push(assistant);

		this.status = "running";
		this.problem = undefined;
		this.startedAt = at;

		const seq = ++this.runSeq;
		const controller = new AbortController();
		this.controller = controller;
		this.emitNow();

		const request: TurnRequest = {
			mode: this.mode,
			contextSnapshot: this.mode === "context" ? (this.contextSnapshot ?? "") : "",
			messages: [...this.llmMessages],
			signal: controller.signal,
			onModel: (label) => {
				if (seq !== this.runSeq) return;
				this.model = label;
				this.emitSoon();
			},
			onText: (nextText) => {
				if (seq !== this.runSeq) return;
				assistant.text = nextText;
				this.emitSoon();
			},
			onThinking: (nextThinking) => {
				if (seq !== this.runSeq) return;
				assistant.thinking = nextThinking;
				this.emitSoon();
			},
			onToolStart: (call) => {
				if (seq !== this.runSeq) return;
				assistant.tools ??= [];
				assistant.tools.push({ ...call });
				this.emitNow();
			},
			onToolEnd: (id, output, isError) => {
				if (seq !== this.runSeq) return;
				const call = assistant.tools?.find((item) => item.id === id);
				if (call) {
					call.status = isError ? "error" : "done";
					call.output = output;
				}
				this.emitNow();
			},
		};

		void this.deps.runTurn(request).then(
			(result) => {
				if (seq !== this.runSeq) return;
				this.controller = undefined;
				this.tokens += result.tokens;
				if (result.text) assistant.text = result.text;
				if (result.thinking) assistant.thinking = result.thinking;
				if (result.aborted) {
					if (!assistant.text && !assistant.tools?.length) {
						this.messages.pop();
						this.llmMessages.pop();
					} else {
						this.llmMessages = [
							...result.messages,
							{
								role: "assistant",
								content: [{ type: "text", text: result.text || "(stopped)" }],
								api: "openai-completions",
								provider: "btw",
								model: this.model ?? "btw",
								usage: emptyUsage(),
								stopReason: "stop",
								timestamp: this.now(),
							},
						];
					}
				} else {
					this.llmMessages = result.messages;
				}
				this.status = "idle";
				this.persist();
				this.emitNow();
			},
			(error: unknown) => {
				if (seq !== this.runSeq) return;
				this.controller = undefined;
				if (!assistant.text && !assistant.tools?.length) {
					this.messages.pop();
					this.llmMessages.pop();
				}
				this.status = "error";
				this.problem = error instanceof Error ? error.message : String(error);
				this.emitNow();
			},
		);

		return this.state;
	}

	stop(): Btw {
		this.controller?.abort();
		return this.state;
	}

	clear(mode?: BtwMode): Btw {
		this.reset(mode ?? this.mode, true);
		return this.state;
	}

	setMode(mode: BtwMode): Btw {
		if (this.status === "running") {
			throw new Error("Stop the current answer before switching modes.");
		}
		if (mode === this.mode) return this.state;
		this.mode = mode;
		if (mode === "tangent") {
			this.contextSnapshot = undefined;
		} else if (this.contextSnapshot === undefined) {
			this.contextSnapshot = snapshotOf(this.deps.entries());
		}
		this.persist();
		this.emitNow();
		return this.state;
	}

	formatInjection(kind: "last" | "thread" = "last"): string {
		const pairs = qaPairs(this.messages);
		if (!pairs.length) throw new Error("Nothing in the side thread to send.");
		if (kind === "last") {
			const last = pairs.at(-1)!;
			return `From /btw side question:\n\nQ: ${last.question}\n\nA: ${last.answer}`;
		}
		const body = pairs.map((pair, idx) => `Q${idx + 1}: ${pair.question}\nA${idx + 1}: ${pair.answer}`).join("\n\n");
		return `From /btw side conversation:\n\n${body}`;
	}

	close(): void {
		this.runSeq++;
		this.controller?.abort();
		this.controller = undefined;
		if (this.throttle) {
			clearTimeout(this.throttle);
			this.throttle = undefined;
		}
		this.dirty = false;
	}

	private reset(mode: BtwMode, save: boolean): void {
		this.runSeq++;
		this.controller?.abort();
		this.controller = undefined;
		this.mode = mode;
		this.status = "idle";
		this.messages = [];
		this.llmMessages = [];
		this.contextSnapshot = undefined;
		this.problem = undefined;
		this.tokens = 0;
		this.startedAt = undefined;
		if (save) {
			this.persist();
			this.emitNow();
		}
	}

	private persist(): void {
		this.deps.save({
			mode: this.mode,
			model: this.model,
			messages: this.messages.map(cloneMessage),
			tokens: this.tokens,
			contextSnapshot: this.contextSnapshot,
		});
	}

	private emitSoon(): void {
		this.dirty = true;
		if (this.throttle) return;
		this.throttle = setTimeout(() => {
			this.throttle = undefined;
			if (!this.dirty) return;
			this.dirty = false;
			this.deps.changed(this.state);
		}, STREAM_THROTTLE_MS);
		this.throttle.unref();
	}

	private emitNow(): void {
		if (this.throttle) {
			clearTimeout(this.throttle);
			this.throttle = undefined;
		}
		this.dirty = false;
		this.deps.changed(this.state);
	}
}

function qaPairs(messages: readonly BtwMessage[]): Array<{ question: string; answer: string }> {
	const pairs: Array<{ question: string; answer: string }> = [];
	let question = "";
	for (const message of messages) {
		if (message.role === "user") {
			question = message.text.trim();
		} else if (message.role === "assistant" && message.text.trim() && question) {
			pairs.push({ question, answer: message.text.trim() });
			question = "";
		}
	}
	return pairs;
}

function rehydrateLlm(messages: readonly BtwMessage[]): Message[] {
	const out: Message[] = [];
	for (const message of messages) {
		if (message.role === "user") {
			out.push({ role: "user", content: message.text, timestamp: message.at });
		} else if (message.text.trim()) {
			out.push({
				role: "assistant",
				content: [{ type: "text", text: message.text }],
				api: "openai-completions",
				provider: "btw",
				model: "btw",
				usage: emptyUsage(),
				stopReason: "stop",
				timestamp: message.at,
			});
		}
	}
	return out;
}

function cloneMessage(message: BtwMessage): BtwMessage {
	return {
		...message,
		...(message.tools ? { tools: message.tools.map((call) => ({ ...call, arguments: { ...call.arguments } })) } : {}),
	};
}

function emptyUsage() {
	return {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
}
