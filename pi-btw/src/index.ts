/** Serves a parallel side conversation over Pi's event bus. No UI, no main-context tools. */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { BtwMode } from "./api.ts";
import { runBtwTurn } from "./model.ts";
import { serve } from "./serve.ts";
import { BtwThread, type SavedBtw } from "./thread.ts";
import type { Entry } from "./transcript.ts";

/** Session custom entry storing the side thread. Never sent to the main model. */
const SAVED = "btw";

export default function piBtw(pi: ExtensionAPI): void {
	let thread: BtwThread | undefined;
	let activeCtx: ExtensionContext | undefined;

	function open(ctx: ExtensionContext): void {
		thread?.close();
		activeCtx = ctx;
		const entries = () => ctx.sessionManager.getBranch();
		const saved = entries()
			.flatMap((entry) => (entry.type === "custom" && entry.customType === SAVED ? [entry.data as SavedBtw] : []))
			.at(-1);
		thread = new BtwThread(
			{
				entries: () => entries() as readonly Entry[],
				runTurn: (request) => runBtwTurn(ctx, request),
				save: (data) => pi.appendEntry(SAVED, data),
				changed: (btw) => pi.events.emit("btw:changed", btw),
			},
			saved,
		);
	}

	function parseMode(value: unknown): BtwMode | undefined {
		return value === "context" || value === "tangent" ? value : undefined;
	}

	serve(pi.events, "btw:rpc:get", () => (thread ? Promise.resolve(thread.state) : undefined));
	serve(pi.events, "btw:rpc:ask", ({ text, mode, fresh }) => {
		if (!thread) return undefined;
		return Promise.resolve(
			thread.ask(typeof text === "string" ? text : "", {
				mode: parseMode(mode),
				fresh: fresh === true,
			}),
		);
	});
	serve(pi.events, "btw:rpc:stop", () => (thread ? Promise.resolve(thread.stop()) : undefined));
	serve(pi.events, "btw:rpc:clear", ({ mode }) => (thread ? Promise.resolve(thread.clear(parseMode(mode))) : undefined));
	serve(pi.events, "btw:rpc:mode", ({ mode }) => {
		if (!thread) return undefined;
		const next = parseMode(mode);
		if (!next) throw new Error('Invalid mode. Use "context" or "tangent".');
		return Promise.resolve(thread.setMode(next));
	});
	serve(pi.events, "btw:rpc:inject", ({ kind }) => {
		if (!thread || !activeCtx) return undefined;
		const which = kind === "thread" ? "thread" : "last";
		const content = thread.formatInjection(which);
		pi.sendUserMessage(content, activeCtx.isIdle() ? undefined : { deliverAs: "followUp" });
		return Promise.resolve(thread.state);
	});

	function handleCommand(args: string, options: { mode?: BtwMode; fresh?: boolean } = {}): void {
		if (!thread) return;
		const question = args.trim();
		try {
			if (question) {
				thread.ask(question, options);
			} else if (options.fresh) {
				thread.clear(options.mode);
			} else if (options.mode) {
				thread.setMode(options.mode);
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			activeCtx?.ui.notify(message, "error");
		}
		pi.events.emit("btw:open", {});
	}

	pi.registerCommand("btw", {
		description: "Open or continue the parallel /btw side conversation",
		handler: async (args) => handleCommand(args),
	});

	pi.registerCommand("btw:new", {
		description: "Start a fresh /btw side conversation with main session context",
		handler: async (args) => handleCommand(args, { mode: "context", fresh: true }),
	});

	pi.registerCommand("btw:tangent", {
		description: "Start a contextless /btw side conversation",
		handler: async (args) => handleCommand(args, { mode: "tangent", fresh: true }),
	});

	pi.on("session_start", (_event, ctx) => {
		open(ctx);
		pi.events.emit("btw:ready", {});
	});
	pi.on("session_tree", (_event, ctx) => {
		open(ctx);
		if (thread) pi.events.emit("btw:changed", thread.state);
	});
	pi.on("session_shutdown", () => {
		thread?.close();
		thread = undefined;
		activeCtx = undefined;
	});
}
