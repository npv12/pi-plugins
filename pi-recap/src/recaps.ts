/** Decides when to write a recap, and keeps the latest one. */
import type { Recap, Written } from "./api.ts";
import { promptFor } from "./prompt.ts";
import { clip, outputLength, transcriptOf, type Entry } from "./transcript.ts";

/** Either one is enough. Both count from the last recap. */
export const EVERY_CHARS = 10_000;
export const EVERY_MS = 3 * 60_000;
const MAX_RECAP = 480;

/** What is kept in the session file. The model never sees it. */
export interface Saved {
	text: string;
	/** The last entry the recaps cover. */
	through: string;
}

export interface Setup {
	/** From the start of the session to now. */
	entries(): readonly Entry[];
	/** Asks the recap model. */
	ask(prompt: string, signal: AbortSignal): Promise<string>;
	save(saved: Saved): void;
	changed(recap: Recap): void;
	now?(): number;
}

export class Recaps {
	/** Recaps cost tokens, so none is written by itself until someone shows them. */
	automatic = false;
	private readonly setup: Setup;
	private readonly now: () => number;
	private saved: Saved | undefined;
	private readonly history: Written[];
	private problem: string | undefined;
	private request: AbortController | undefined;
	private written = 0;
	/** The last recap, or the first work when there was none. */
	private since: number | undefined;

	constructor(setup: Setup, saved?: Saved, history: Written[] = []) {
		this.setup = setup;
		this.now = setup.now ?? Date.now;
		this.saved = saved;
		this.history = history;
	}

	get recap(): Recap {
		return { text: this.saved?.text, writing: this.request !== undefined, problem: this.problem, history: [...this.history] };
	}

	/** The agent said, thought or asked for something. */
	count(message: { role: string; content?: unknown }): void {
		this.written += outputLength(message);
		this.since ??= this.now();
	}

	/** Between two steps, so long runs are recapped while they go on. */
	step(): void {
		if (this.automatic && !this.request && this.due()) void this.write(false);
	}

	/** Asked for by a person, so with nothing new it recaps the whole session. */
	generate(): void {
		void this.write(true);
	}

	/** Ends a recap that is being written. */
	close(): void {
		this.request?.abort();
		this.request = undefined;
	}

	private due(): boolean {
		return this.written >= EVERY_CHARS || (this.since !== undefined && this.now() - this.since >= EVERY_MS);
	}

	private restart(): void {
		this.written = 0;
		this.since = this.now();
	}

	private keep(saved: Saved): void {
		this.saved = saved;
		this.history.push({ text: saved.text, at: this.now() });
		this.setup.save(saved);
	}

	private async write(asked: boolean): Promise<void> {
		this.close();
		this.restart();
		const entries = this.setup.entries();
		const recent = transcriptOf(entries, this.saved?.through);
		const transcript = recent ?? (asked ? transcriptOf(entries) : undefined);
		if (!transcript) return;

		// Over the whole session the last recap stays out, or the model skips all it covers.
		const prompt = promptFor(transcript.text, recent && this.saved?.text);
		const request = new AbortController();
		this.request = request;
		this.problem = undefined;
		this.setup.changed(this.recap);
		let text = "";
		let problem: string | undefined;
		try {
			text = (await this.setup.ask(prompt, request.signal)).replace(/\s+/g, " ").replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").trim();
			if (!text) problem = "The recap model returned no text.";
		} catch (error) {
			problem = error instanceof Error ? error.message : String(error);
		}
		if (this.request !== request) return; // Closed, or a newer one took over.

		this.request = undefined;
		this.problem = problem;
		if (text) this.keep({ text: clip(text, MAX_RECAP), through: transcript.through });
		else this.since = this.now(); // Not again right away, but what was written meanwhile still counts.
		this.setup.changed(this.recap);
		this.step();
	}
}
