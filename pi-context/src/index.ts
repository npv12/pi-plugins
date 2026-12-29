/** Serves what fills the context window, and what it cost, over Pi's event bus. See README.md for the protocol. */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Context, Part } from "./api.ts";
import { instructionFiles } from "./instructions.ts";
import { contextParts } from "./parts.ts";
import { serve } from "./serve.ts";
import { skillsIn } from "./skills.ts";
import { sumUsage, type UsageEntry } from "./usage.ts";

export default function piContext(pi: ExtensionAPI): void {
	let ctx: ExtensionContext | undefined;
	/** Someone asked in this session, so changes are told. */
	let watched = false;

	function read(session: ExtensionContext): Context {
		const entries = session.sessionManager.getBranch();
		return {
			usage: sumUsage(entries as readonly UsageEntry[]),
			compactions: entries.filter(({ type }) => type === "compaction").length,
			instructions: instructionFiles(session.getSystemPrompt(), session.cwd).map(({ path }) => path),
			skills: skillsIn(entries as Parameters<typeof skillsIn>[0]),
		};
	}

	function parts(session: ExtensionContext): Part[] {
		const active = new Set(pi.getActiveTools());
		return contextParts({
			cwd: session.cwd,
			systemPrompt: session.getSystemPrompt(),
			tools: pi.getAllTools().filter((tool) => active.has(tool.name) && tool.exposure !== "hidden"),
			messages: session.sessionManager.buildSessionProjection().messages,
			reported: session.getContextUsage()?.tokens,
		});
	}

	function instruction(session: ExtensionContext, path: unknown): string {
		const file = instructionFiles(session.getSystemPrompt(), session.cwd).find((each) => each.path === path);
		if (!file) throw new Error(`${path} is not among the instructions.`);
		return file.content;
	}

	function tell(): void {
		if (ctx && watched) pi.events.emit("context:changed", read(ctx));
	}

	function close(): void {
		ctx = undefined;
		watched = false;
	}

	serve(pi.events, "context:rpc:get", () => {
		if (!ctx) return undefined;
		watched = true;
		return Promise.resolve(read(ctx));
	});
	serve(pi.events, "context:rpc:instruction", ({ path }) => ctx && Promise.resolve(instruction(ctx, path)));
	serve(pi.events, "context:rpc:parts", () => ctx && Promise.resolve(parts(ctx)));

	pi.on("session_start", (_event, session) => {
		close();
		ctx = session;
		pi.events.emit("context:ready", {});
	});
	pi.on("session_shutdown", close);
	pi.on("session_tree", tell);
	pi.on("session_compact", tell);
	pi.on("agent_settled", tell);
	// The entry is written after this event, so look a moment later.
	pi.on("message_end", () => void setTimeout(tell, 0).unref());
}
