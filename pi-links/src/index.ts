/** Serves the links in the conversation to other extensions over Pi's event bus. See README.md for the protocol. */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Links } from "./api.ts";
import { Github } from "./github.ts";
import { linksIn, type Entry } from "./links.ts";
import { serve } from "./serve.ts";

export default function piLinks(pi: ExtensionAPI): void {
	const github = new Github(pi);
	let ctx: ExtensionContext | undefined;
	/** Someone asked in this session, so new links are looked for. */
	let watched = false;
	let last = "";

	function read(session: ExtensionContext): Links {
		const links = linksIn(session.sessionManager.getBranch() as readonly Entry[]);
		void github.learn(links, session.cwd, tell);
		return { links: github.describe(links) };
	}

	function tell(): void {
		if (!ctx || !watched) return;
		const links = read(ctx);
		const text = JSON.stringify(links);
		if (text === last) return;
		last = text;
		pi.events.emit("links:changed", links);
	}

	function close(): void {
		ctx = undefined;
		watched = false;
		last = "";
	}

	serve(pi.events, "links:rpc:get", () => {
		if (!ctx) return undefined;
		watched = true;
		return Promise.resolve(read(ctx));
	});

	pi.on("session_start", (_event, session) => {
		close();
		ctx = session;
		pi.events.emit("links:ready", {});
	});
	pi.on("session_shutdown", close);
	pi.on("session_tree", tell);
	pi.on("agent_settled", tell);
	// The entry is written after this event, so look a moment later.
	pi.on("message_end", () => void setTimeout(tell, 0).unref());
}
