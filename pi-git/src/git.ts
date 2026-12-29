/** Read-only Git queries. */
import type { GitFile, Repository } from "./api.ts";

/** The part of Pi's extension API this needs. */
export interface Shell {
	exec(command: string, args: string[], options: { cwd: string; timeout: number }): Promise<{ stdout: string; stderr: string; code: number }>;
}

const STATES: Record<string, GitFile["state"]> = { "?": "new", A: "added", D: "deleted", R: "renamed" };
/** Both sides changed it, added it or deleted it. */
const CONFLICT = /U|AA|DD/;

/** Without optional locks, a check never gets in the way of a Git command of yours. */
const git = (shell: Shell, cwd: string, ...args: string[]) => shell.exec("git", ["--no-optional-locks", ...args], { cwd, timeout: 5000 });

/** Undefined outside a repository. */
export async function gitStatus(shell: Shell, cwd: string): Promise<Repository | undefined> {
	const status = await git(shell, cwd, "status", "--porcelain=v1", "-z", "--branch", "--untracked-files=all");
	if (status.code !== 0) return undefined;
	const parsed = parseStatus(status.stdout);
	if (parsed.files.length) addStats(parsed.files, (await git(shell, cwd, "diff", "--numstat", "-z", "--find-renames", "HEAD")).stdout);
	const remote = await git(shell, cwd, "remote", "get-url", "origin");
	parsed.github = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\s*$/.exec(remote.stdout)?.[1];
	return parsed;
}

export function parseStatus(stdout: string): Repository {
	const [head = "", ...records] = stdout.split("\0");
	const files: GitFile[] = [];
	for (let i = 0; i < records.length; i++) {
		const record = records[i]!;
		if (!record) continue;
		const codes = record.slice(0, 2);
		const state = CONFLICT.test(codes) ? "conflict" : (STATES[codes.trim().charAt(0)] ?? "modified");
		const file: GitFile = { path: record.slice(3), state };
		if (state === "renamed") file.from = records[++i];
		files.push(file);
	}
	const branch = head.replace(/^## (No commits yet on )?/, "").replace(/\.\.\..*$/, "");
	return { branch: branch.startsWith("HEAD (") ? "detached" : branch, files };
}

function addStats(files: GitFile[], numstat: string): void {
	const byPath = new Map(files.map((file) => [file.path, file]));
	const records = numstat.split("\0");
	for (let i = 0; i < records.length; i++) {
		const [added, removed, name] = records[i]!.split("\t");
		// A renamed file has no name here. Its old and new ones are the next two records.
		const path = name === "" ? records[(i += 2)] : name;
		const file = path && byPath.get(path);
		if (file && added !== "-") Object.assign(file, { added: Number(added), removed: Number(removed) });
	}
}

export async function gitDiff(shell: Shell, cwd: string, file: GitFile): Promise<string> {
	if (file.path.endsWith("/")) return "This folder is a Git repository of its own.";
	const root = (await git(shell, cwd, "rev-parse", "--show-toplevel")).stdout.trim() || cwd;
	const what = file.state === "new" ? ["--no-index", "--", "/dev/null", file.path] : [await lastCommit(shell, root), "--", ...(file.from ? [file.from] : []), file.path];
	const { stdout, stderr } = await git(shell, root, "diff", "--no-color", "--no-ext-diff", "--find-renames", ...what);
	return stdout || stderr || "No textual changes.";
}

/** Before the first commit, everything is compared with an empty folder. */
async function lastCommit(shell: Shell, cwd: string): Promise<string> {
	const { code } = await git(shell, cwd, "rev-parse", "--quiet", "--verify", "HEAD");
	return code === 0 ? "HEAD" : (await git(shell, cwd, "hash-object", "-t", "tree", "/dev/null")).stdout.trim();
}
