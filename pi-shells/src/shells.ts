/** Waits for commands, and keeps those that moved to the background. */
import type { BashToolDetails, createBashToolDefinition } from "@earendil-works/pi-coding-agent";
import type { Shell } from "./api.ts";

type Bash = ReturnType<typeof createBashToolDefinition>;
export type Result = Awaited<ReturnType<Bash["execute"]>>;
export type OnUpdate = NonNullable<Parameters<Bash["execute"]>[3]>;

export const MOVE_AFTER = 120_000;
/** Times and output move while something runs. */
const TICK = 1_000;

export interface Command {
	id: string;
	command: string;
	/** The agent's own. It no longer stops the command once that is in the background. */
	signal?: AbortSignal;
	onUpdate?: OnUpdate;
	run: (signal: AbortSignal, onUpdate: OnUpdate) => Promise<Result>;
}

export class ShellList {
	private readonly shells: Shell[] = [];
	private readonly running = new Map<string, AbortController>();
	/** Moves a command that is still waited for. */
	private readonly waiting = new Set<() => void>();
	private readonly changed: () => void;
	private readonly ended: (shell: Shell) => void;
	private timer: ReturnType<typeof setInterval> | undefined;

	constructor(changed: () => void, ended: (shell: Shell) => void) {
		this.changed = changed;
		this.ended = ended;
	}

	/** Newest first. */
	all(): Shell[] {
		return this.shells.map((shell) => ({ ...shell })).reverse();
	}

	/** One that ended before this session was opened again. */
	remember(shell: Shell): void {
		this.shells.push(shell);
	}

	/** The command's result, or its shell when it moved to the background first. */
	async run({ id, command, signal, onUpdate, run }: Command): Promise<{ result: Result } | { shell: Shell }> {
		const stop = new AbortController();
		const abort = () => stop.abort();
		if (signal?.aborted) abort();
		signal?.addEventListener("abort", abort, { once: true });

		const shell: Shell = { id, command, status: "running", startedAt: Date.now(), output: "" };
		let moved = false;
		const work = run(stop.signal, (update) => {
			shell.output = textOf(update);
			if (!moved) onUpdate?.(update);
		});
		let move!: () => void;
		const moving = new Promise<undefined>((resolve) => (move = () => resolve(undefined)));
		const timer = setTimeout(move, MOVE_AFTER);
		this.waiting.add(move);
		try {
			const result = await Promise.race([work, moving]);
			if (result) return { result };
		} finally {
			clearTimeout(timer);
			this.waiting.delete(move);
			signal?.removeEventListener("abort", abort);
		}

		moved = true;
		this.shells.push(shell);
		this.running.set(id, stop);
		const end = (output: string, failed: boolean) => {
			shell.output = output;
			shell.status = stop.signal.aborted ? "stopped" : failed ? "error" : "completed";
			shell.completedAt = Date.now();
			this.running.delete(id);
			this.tick();
			this.ended({ ...shell });
		};
		void work.then(
			(result) => end(textOf(result), (result as { isError?: boolean }).isError === true),
			(error: Error) => end(error.message, true),
		);
		this.tick();
		return { shell: { ...shell } };
	}

	moveAll(): void {
		for (const move of this.waiting) move();
	}

	stop(id: string): void {
		this.running.get(id)?.abort();
	}

	stopAll(): void {
		for (const stop of this.running.values()) stop.abort();
	}

	private tick(): void {
		if (this.running.size) this.timer ??= setInterval(this.changed, TICK);
		else {
			clearInterval(this.timer);
			this.timer = undefined;
		}
		this.changed();
	}
}

function textOf({ content }: { content: Result["content"]; details?: BashToolDetails }): string {
	return content.map((part) => (part.type === "text" ? part.text : "")).join("");
}
