/** Serves recaps to other extensions over Pi's event bus. See README.md for the protocol. */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { askModel } from "./model.ts";
import { Recaps, type Saved } from "./recaps.ts";
import { serve } from "./serve.ts";
import type { Entry } from "./transcript.ts";

/** The session entry that keeps them. It is not part of the conversation. */
const SAVED = "recap";

export default function piRecap(pi: ExtensionAPI): void {
	let recaps: Recaps | undefined;

	function open(ctx: ExtensionContext): void {
		const automatic = recaps?.automatic ?? false;
		recaps?.close();
		const entries = () => ctx.sessionManager.getBranch();
		const saved = entries().flatMap((entry) => (entry.type === "custom" && entry.customType === SAVED ? [{ ...(entry.data as Saved), at: Date.parse(entry.timestamp) }] : []));
		const history = saved.map(({ text, at }) => ({ text, at }));
		recaps = new Recaps({
			entries: () => entries() as readonly Entry[],
			ask: (prompt, signal) => askModel(ctx, prompt, signal),
			save: (saved) => pi.appendEntry(SAVED, saved),
			changed: (recap) => pi.events.emit("recap:changed", recap),
		}, saved.at(-1), history);
		recaps.automatic = automatic;
	}

	serve(pi.events, "recap:rpc:get", () => {
		if (!recaps) return undefined;
		recaps.automatic = true;
		return Promise.resolve(recaps.recap);
	});
	serve(pi.events, "recap:rpc:generate", () => {
		if (!recaps) return undefined;
		recaps.generate();
		return Promise.resolve(recaps.recap);
	});

	pi.on("session_start", (_event, ctx) => {
		open(ctx);
		pi.events.emit("recap:ready", {});
	});
	// Another branch has its own work, and its own last recap.
	pi.on("session_tree", (_event, ctx) => {
		open(ctx);
		if (recaps) pi.events.emit("recap:changed", recaps.recap);
	});
	pi.on("session_shutdown", () => {
		recaps?.close();
		recaps = undefined;
	});
	pi.on("message_end", ({ message }) => {
		if (message.role === "assistant") recaps?.count(message);
	});
	pi.on("turn_end", () => recaps?.step());
}
