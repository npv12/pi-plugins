/** Reads and validates .pi/mcp.local.json for a project directory. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServerConfig } from "@earendil-works/pi-coding-agent";

export interface LoadedLocalMcp {
	path: string;
	servers: Array<{ name: string; config: McpServerConfig }>;
	errors: string[];
}

export function loadLocalMcpFile(cwd: string): LoadedLocalMcp {
	const path = join(cwd, ".pi", "mcp.local.json");
	if (!existsSync(path)) return { path, servers: [], errors: [] };

	let parsed: unknown;
	try {
		const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
		parsed = JSON.parse(raw);
	} catch (error) {
		return {
			path,
			servers: [],
			errors: [`${path}: ${error instanceof Error ? error.message : String(error)}`],
		};
	}

	if (!isRecord(parsed) || (parsed.mcpServers !== undefined && !isRecord(parsed.mcpServers))) {
		return { path, servers: [], errors: [`${path}: expected an object with an "mcpServers" object`] };
	}

	const servers: Array<{ name: string; config: McpServerConfig }> = [];
	const errors: string[] = [];
	for (const [name, value] of Object.entries(parsed.mcpServers ?? {})) {
		if (!isRecord(value)) {
			errors.push(`${path}: server "${name}" must be an object`);
			continue;
		}
		if (value.enabled === false) continue;
		if (typeof value.command !== "string" && typeof value.url !== "string") {
			errors.push(`${path}: server "${name}" must define "command" or "url"`);
			continue;
		}
		servers.push({ name, config: value as unknown as McpServerConfig });
	}
	return { path, servers, errors };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
