/** Registers project-local MCP servers from <cwd>/.pi/mcp.local.json on session start. */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { loadLocalMcpFile } from "./load.ts";

export default function piMcpLocal(pi: ExtensionAPI): void {
	const registered = new Set<string>();

	function clear(): void {
		for (const name of registered) {
			try {
				pi.unregisterMcpServer(name);
			} catch {
				// Already removed during shutdown or reload.
			}
		}
		registered.clear();
	}

	function sync(ctx: ExtensionContext): void {
		clear();
		if (!ctx.isProjectTrusted()) return;
		const { servers, errors } = loadLocalMcpFile(ctx.cwd);
		for (const { name, config } of servers) {
			try {
				pi.registerMcpServer(name, config);
				registered.add(name);
			} catch (error) {
				errors.push(`mcp.local.json "${name}": ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		if (errors.length) {
			ctx.ui.notify(errors.join("\n"), "warning");
		}
	}

	pi.on("session_start", (_event, ctx) => sync(ctx));
	pi.on("session_shutdown", clear);
}
