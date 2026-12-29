/** Pi's own bash tool, except that slow commands move to the background. See README.md for the protocol. */
import { type ExtensionAPI, type ExtensionContext, createBashToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { Shell, Shells } from "./api.ts";
import { serve } from "./serve.ts";
import { ShellList } from "./shells.ts";

/** The message the agent gets when a shell ends. Its details are the `Shell`. */
const ENDED = "shell-ended";

const OUTCOME = { running: "", completed: "finished", error: "failed", stopped: "was stopped by the user" };

export default function piShells(pi: ExtensionAPI): void {
	let list: ShellList | undefined;
	/** Ended, but the agent has not been told yet. */
	const untold = new Map<string, Shell>();

	const get = async (from: ShellList): Promise<Shells> => ({ shells: from.all() });

	function tell(shell: Shell, triggerTurn: boolean): void {
		const content = `Background command ${OUTCOME[shell.status]}: ${shell.command}\n\n${shell.output}`;
		pi.sendMessage({ customType: ENDED, content, display: true, details: shell }, { deliverAs: "steer", triggerTurn });
	}

	function open(ctx: ExtensionContext): void {
		close();
		// Subagents and `pi -p` end with their last answer, so there a command is waited for.
		if (ctx.mode !== "tui") return;
		const opened: ShellList = new ShellList(
			() => {
				if (list === opened) pi.events.emit("shells:changed", { shells: opened.all() });
			},
			(shell) => {
				if (list !== opened) return;
				untold.set(shell.id, shell);
				tell(shell, shell.status !== "stopped");
			},
		);
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom_message" && entry.customType === ENDED) opened.remember(entry.details as Shell);
		}
		list = opened;
		pi.events.emit("shells:ready", {});
	}

	function close(): void {
		const closing = list;
		list = undefined;
		untold.clear();
		closing?.stopAll();
	}

	const native = createBashToolDefinition(process.cwd());
	pi.registerTool({
		...native,
		description: `${native.description} A command still running after 2 minutes moves to the background, and its result comes in a later message.`,
		outputSchema: Type.Union([native.outputSchema!, Type.Object({ status: Type.Literal("running"), output: Type.String() })]),
		async execute(id, params, signal, onUpdate, ctx) {
			const { shellPath, shellCommandPrefix: commandPrefix } = pi.getSettings();
			const bash = createBashToolDefinition(ctx.cwd, { shellPath, commandPrefix });
			if (!list) return bash.execute(id, params, signal, onUpdate, ctx);
			const outcome = await list.run({
				id,
				command: params.command,
				signal,
				onUpdate,
				run: (ownSignal, update) => bash.execute(id, params, ownSignal, update, ctx),
			});
			if ("result" in outcome) return outcome.result;
			const { output } = outcome.shell;
			const text =
				"Still running, now in the background. Its result comes in a message when it ends, so do not wait for it or run it again." +
				(output && `\n\nOutput so far:\n${output}`);
			return { content: [{ type: "text", text }], details: undefined, structuredContent: { status: "running", output } };
		},
	});

	pi.registerShortcut("ctrl+b", {
		description: "Move the running command to the background",
		handler: () => list?.moveAll(),
	});

	serve(pi.events, "shells:rpc:get", () => list && get(list));
	serve(pi.events, "shells:rpc:stop", ({ id }) => {
		list?.stop(id as string);
		return list && get(list);
	});

	pi.on("session_start", (_event, ctx) => open(ctx));
	pi.on("session_shutdown", close);
	pi.on("message_start", ({ message }) => {
		if (message.role === "custom" && message.customType === ENDED) untold.delete((message.details as Shell).id);
	});
	// Esc also drops messages that were waiting for the agent. It hears of those with your next message.
	pi.on("agent_settled", () => {
		for (const shell of untold.values()) tell(shell, false);
	});
}
