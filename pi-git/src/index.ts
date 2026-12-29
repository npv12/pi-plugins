/** Serves the state of the repository to other extensions over Pi's event bus. See README.md for the protocol. */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Git, GitFile } from "./api.ts";
import { gitDiff, gitStatus } from "./git.ts";
import { serve } from "./serve.ts";

/** Git starts a process, so a burst of tool calls becomes one check. */
const DELAY = 200;

export default function piGit(pi: ExtensionAPI): void {
	let ctx: ExtensionContext | undefined;
	/** Someone asked in this session, so changes are looked for. */
	let watched = false;
	let last = "";
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function check(cwd: string): Promise<Git> {
		const git: Git = { repository: await gitStatus(pi, cwd) };
		last = JSON.stringify(git);
		return git;
	}

	function refresh(): void {
		if (!watched) return;
		clearTimeout(timer);
		timer = setTimeout(async () => {
			const session = ctx;
			if (!session) return;
			const before = last;
			const git = await check(session.cwd).catch(() => undefined);
			if (git && ctx === session && last !== before) pi.events.emit("git:changed", git);
		}, DELAY);
		timer.unref();
	}

	function close(): void {
		clearTimeout(timer);
		ctx = undefined;
		watched = false;
	}

	serve(pi.events, "git:rpc:get", () => {
		if (!ctx) return undefined;
		watched = true;
		return check(ctx.cwd);
	});
	serve(pi.events, "git:rpc:diff", ({ file }) => ctx && gitDiff(pi, ctx.cwd, file as GitFile));

	pi.on("session_start", (_event, session) => {
		close();
		ctx = session;
		pi.events.emit("git:ready", {});
	});
	pi.on("session_shutdown", close);
	pi.on("tool_execution_end", refresh);
	pi.on("agent_settled", refresh);
}
