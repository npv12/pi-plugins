import { homedir } from "node:os";
import { basename, relative, resolve, sep } from "node:path";

export interface ToolResultLike {
	content?: Array<{ type?: string; text?: string }>;
	details?: Record<string, unknown>;
	isError?: boolean;
}

export function record(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

export function stringValue(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}

export function numberValue(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function resultText(result: ToolResultLike | undefined): string {
	if (!result || !Array.isArray(result.content)) return "";
	return result.content
		.filter((block) => block?.type === "text" && typeof block.text === "string")
		.map((block) => block.text as string)
		.join("\n");
}

export function countLines(text: string): number {
	if (!text) return 0;
	const trimmed = text.endsWith("\n") ? text.slice(0, -1) : text;
	return trimmed ? trimmed.split("\n").length : 0;
}

export function countNonEmptyLines(text: string): number {
	return text.split("\n").filter((line) => line.trim().length > 0).length;
}

export function shortPath(raw: string, cwd?: string): string {
	if (!raw) return "";
	let value = raw;
	const home = homedir();
	if (value === home) return "~";
	if (value.startsWith(`${home}${sep}`)) value = `~${value.slice(home.length)}`;
	if (cwd && !value.startsWith("~")) {
		const absolute = resolve(cwd, raw);
		const rel = relative(cwd, absolute);
		if (rel && !rel.startsWith("..") && !rel.startsWith(sep)) return rel;
	}
	return value;
}

export function compactCommand(command: string): string {
	const firstLine = command.split("\n")[0] ?? command;
	const extra = command.includes("\n") ? ` (+${countLines(command) - 1} lines)` : "";
	return `${firstLine}${extra}`;
}

export function argsSummary(toolName: string, args: unknown, cwd?: string): string {
	const value = record(args) ?? {};
	const path = stringValue(value.file_path) ?? stringValue(value.path);
	const range = [];
	if (typeof value.offset === "number") range.push(`:${value.offset}`);
	if (typeof value.limit === "number") range.push(`+${value.limit}`);
	switch (toolName) {
		case "read":
			return `${shortPath(path ?? "", cwd)}${range.join("") || ""}`;
		case "write": {
			const lines = countLines(stringValue(value.content) ?? "");
			return `${shortPath(path ?? "", cwd)}${lines ? ` · ${lines} lines` : ""}`;
		}
		case "edit":
			return shortPath(path ?? "", cwd);
		case "bash":
		case "powershell":
			return compactCommand(stringValue(value.command) ?? "");
		case "grep": {
			const pattern = stringValue(value.pattern) ?? "";
			const where = stringValue(value.path);
			const glob = stringValue(value.glob);
			return `${pattern ? `/${pattern}/` : "…"}${where ? ` in ${shortPath(where, cwd)}` : ""}${glob ? ` (${glob})` : ""}`;
		}
		case "find": {
			const pattern = stringValue(value.pattern) ?? "";
			const where = stringValue(value.path);
			return `${pattern || "…"}${where ? ` in ${shortPath(where, cwd)}` : ""}`;
		}
		case "ls":
			return shortPath(path ?? ".", cwd);
		case "mcp":
			return "";
		default: {
			const entries = Object.entries(value)
				.filter(([, entry]) => entry !== undefined && entry !== null)
				.map(([key, entry]) => `${key}=${typeof entry === "string" ? entry : JSON.stringify(entry)}`);
			const joined = entries.join(" ");
			return joined.length > 90 ? `${joined.slice(0, 87)}...` : joined;
		}
	}
}

export function summarizeSuccess(toolName: string, args: unknown, result: ToolResultLike | undefined, cwd?: string): string | null {
	const details = record(result?.details) ?? {};
	const text = resultText(result);
	switch (toolName) {
		case "read": {
			const lines = countLines(text);
			return lines ? `${lines} lines` : null;
		}
		case "write": {
			const lines = countLines(stringValue(record(args)?.content) ?? "");
			return lines ? `${lines} lines` : "written";
		}
		case "edit": {
			const diff = stringValue(details.diff) ?? "";
			if (diff) {
				let add = 0;
				let del = 0;
				for (const line of diff.split("\n")) {
					if (line.startsWith("+") && !line.startsWith("+++")) add += 1;
					else if (line.startsWith("-") && !line.startsWith("---")) del += 1;
				}
				return `+${add} -${del}`;
			}
			return "updated";
		}
		case "bash":
		case "powershell": {
			const lines = countLines(text.trim());
			const truncation = record(details.truncation);
			const truncated = truncation?.truncated === true ? " · truncated" : "";
			return `${lines} ${lines === 1 ? "line" : "lines"}${truncated}`;
		}
		case "grep": {
			const lines = countNonEmptyLines(text);
			return `${lines} ${lines === 1 ? "match" : "matches"}`;
		}
		case "find": {
			const lines = countNonEmptyLines(text);
			return `${lines} ${lines === 1 ? "file" : "files"}`;
		}
		case "ls": {
			const lines = countNonEmptyLines(text);
			return `${lines} ${lines === 1 ? "entry" : "entries"}`;
		}
		default: {
			const lines = countLines(text.trim());
			return lines ? `${lines} ${lines === 1 ? "line" : "lines"}` : null;
		}
	}
}

export function errorSummary(result: ToolResultLike | undefined): string {
	const text = resultText(result).trim();
	if (!text) return "failed";
	const lines = text.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 2).join(" · ");
	return lines.length > 180 ? `${lines.slice(0, 177)}...` : lines;
}

export function resultSummary(toolName: string, args: unknown, result: ToolResultLike | undefined, cwd?: string): string {
	if (result?.isError) return errorSummary(result);
	return summarizeSuccess(toolName, args, result, cwd) ?? "done";
}

export function firstLine(text: string, max = 120): string {
	const line = text.trim().split("\n")[0] ?? "";
	return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export function displayToolName(toolName: string): string {
	if (toolName.startsWith("mcp__")) {
		const parts = toolName.split("__");
		return parts.length >= 3 ? `${parts[1]} · ${parts.slice(2).join("__")}` : toolName;
	}
	return toolName;
}

export function toolLabel(toolName: string, args: unknown, cwd?: string): string {
	const summary = argsSummary(toolName, args, cwd);
	return summary ? `${displayToolName(toolName)} ${summary}` : displayToolName(toolName);
}

export function gitStatusLabel(code: string): string {
	const index = code[0] ?? "?";
	const worktree = code[1] ?? " ";
	if (code.startsWith("??")) return "untracked";
	if (index === "A") return "added";
	if (index === "D" || worktree === "D") return "deleted";
	if (index === "R") return "renamed";
	if (index === "M" || worktree === "M") return "modified";
	if (index === "U" || worktree === "U") return "conflict";
	return code.trim() || "changed";
}

export function safeBasename(path: string): string {
	return basename(path) || path;
}
