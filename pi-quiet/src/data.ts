import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { GitFile, GitSummary, ResourceSnapshot, SkillInfo } from "./state.ts";
import { gitStatusLabel } from "./tool-summary.ts";

export async function readGitSummary(pi: ExtensionAPI, cwd: string, branch: string | null): Promise<GitSummary | null> {
	try {
		const status = await pi.exec("git", ["status", "--porcelain=v1"], { cwd, timeout: 4000 });
		if (status.code !== 0) return null;
		const files: GitFile[] = [];
		for (const line of status.stdout.split("\n")) {
			if (line.length < 4) continue;
			const code = line.slice(0, 2);
			let pathText = line.slice(3).trim();
			if (code[0] === "R" && pathText.includes(" -> ")) {
				pathText = pathText.split(" -> ").pop() ?? pathText;
			}
			if (!pathText) continue;
			const untracked = code === "??";
			files.push({ path: pathText, status: gitStatusLabel(code), untracked });
		}
		if (files.length === 0) {
			return { branch, files: [], changed: 0, additions: 0, deletions: 0 };
		}

		let numstat = await pi.exec("git", ["diff", "--numstat", "HEAD", "--"], { cwd, timeout: 4000 });
		if (numstat.code !== 0) numstat = await pi.exec("git", ["diff", "--numstat", "--"], { cwd, timeout: 4000 });
		const stats = new Map<string, { additions: number; deletions: number }>();
		if (numstat.code === 0) {
			for (const line of numstat.stdout.split("\n")) {
				const parts = line.split("\t");
				if (parts.length < 3) continue;
				const additions = Number.parseInt(parts[0]!, 10);
				const deletions = Number.parseInt(parts[1]!, 10);
				const path = parts.slice(2).join("\t").replace(/^"|"$/g, "");
				if (Number.isFinite(additions) && Number.isFinite(deletions)) {
					stats.set(path, { additions, deletions });
				}
			}
		}

		let additions = 0;
		let deletions = 0;
		for (const file of files) {
			const stat = stats.get(file.path);
			if (stat) {
				file.additions = stat.additions;
				file.deletions = stat.deletions;
				additions += stat.additions;
				deletions += stat.deletions;
			}
		}
		return { branch, files, changed: files.length, additions, deletions };
	} catch {
		return null;
	}
}

export async function readGitDiff(pi: ExtensionAPI, cwd: string, file: GitFile): Promise<string> {
	if (file.untracked) {
		try {
			const result = await pi.exec("git", ["diff", "--no-index", "--no-color", "/dev/null", file.path], { cwd, timeout: 4000 });
			if (result.stdout.trim()) return result.stdout;
		} catch {
			// fall through to an empty note
		}
		return "(untracked file — no diff available)";
	}
	const result = await pi.exec("git", ["diff", "--no-color", "HEAD", "--", file.path], { cwd, timeout: 5000 });
	if (result.stdout.trim()) return result.stdout;
	const unstaged = await pi.exec("git", ["diff", "--no-color", "--", file.path], { cwd, timeout: 5000 });
	if (unstaged.stdout.trim()) return unstaged.stdout;
	const show = await pi.exec("git", ["show", "--no-color", "--format=", "HEAD", "--", file.path], { cwd, timeout: 5000 });
	if (show.stdout.trim()) return show.stdout;
	return "(no diff available)";
}

export function readSkillPreview(path: string | undefined, maxLines = 16, maxChars = 2400): string[] {
	if (!path) return ["(no skill file path recorded)"];
	try {
		const text = readFileSyncBounded(path, maxChars);
		const lines = text.split("\n");
		const preview: string[] = [];
		for (const line of lines) {
			if (preview.length >= maxLines) break;
			preview.push(line.length > 110 ? `${line.slice(0, 107)}...` : line);
		}
		if (lines.length > maxLines) preview.push(`... ${lines.length - maxLines} more lines`);
		return preview;
	} catch {
		return ["(could not read skill file)"];
	}
}

function readFileSyncBounded(path: string, maxChars: number): string {
	// Avoid pulling a huge skill file into the UI; read only the prefix we show.
	return readFileSync(path, "utf8").slice(0, maxChars);
}

function existingInstructions(cwd: string): string[] {
	const candidates = [
		{ path: join(cwd, "AGENTS.md"), label: "AGENTS.md" },
		{ path: join(cwd, "CLAUDE.md"), label: "CLAUDE.md" },
		{ path: join(getAgentDir(), "AGENTS.md"), label: "~/.pi/agent/AGENTS.md" },
	];
	return candidates.filter((candidate) => existsSync(candidate.path)).map((candidate) => candidate.label);
}

export function refreshResourcesData(pi: ExtensionAPI, ctx: ExtensionContext): ResourceSnapshot {
	let commands: ReturnType<ExtensionAPI["getCommands"]> = [];
	try {
		commands = pi.getCommands();
	} catch {
		commands = [];
	}
	let allTools: ReturnType<ExtensionAPI["getAllTools"]> = [];
	try {
		allTools = pi.getAllTools();
	} catch {
		allTools = [];
	}
	const activeTools = new Set<string>();
	try {
		for (const name of pi.getActiveTools()) activeTools.add(name);
	} catch {
		// leave empty
	}
	let mcp: ResourceSnapshot["mcp"] = [];
	try {
		mcp = pi.getMcpServers().map((server) => {
			const config = server.config as unknown as Record<string, unknown>;
			const transport = typeof config.url === "string" ? "remote" : typeof config.command === "string" ? "stdio" : undefined;
			return { name: server.name, transport };
		});
	} catch {
		mcp = [];
	}
	const skills: SkillInfo[] = commands
		.filter((command) => command.source === "skill")
		.map((command) => ({
			name: command.name.replace(/^skill:/, ""),
			command: `/${command.name}`,
			description: command.description,
			path: command.sourceInfo?.path,
			scope: command.sourceInfo?.scope,
		}));
	const prompts = commands
		.filter((command) => command.source === "prompt")
		.map((command) => ({ name: command.name, description: command.description }));
	const extensionCommands = commands
		.filter((command) => command.source === "extension")
		.map((command) => ({ name: command.name, description: command.description, source: command.source }));
	return {
		tools: allTools
			.filter((tool) => tool.exposure !== "hidden")
			.map((tool) => ({
				name: tool.name,
				description: tool.description,
				active: activeTools.has(tool.name),
				exposure: tool.exposure,
				source: tool.sourceInfo?.source,
			})),
		skills,
		prompts,
		commands: extensionCommands,
		mcp,
		instructions: existingInstructions(ctx.cwd),
	};
}

export function safePathLabel(path: string): string {
	return basename(path) || path;
}
