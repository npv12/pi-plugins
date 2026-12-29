import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { gitDiff, gitStatus, parseStatus, type Shell } from "../src/git.ts";

const shell: Shell = {
	exec: (command, args, { cwd }) => new Promise((resolve) => execFile(command, args, { cwd }, (error, stdout, stderr) => resolve({ stdout, stderr, code: error ? 1 : 0 }))),
};

test("status handles spaces, renames, new files and new repositories", () => {
	const { branch, files } = parseStatus("## main...origin/main [ahead 1]\0 M a b.ts\0R  new.ts\0old.ts\0?? c.ts\0");
	assert.equal(branch, "main");
	assert.deepEqual(files.map(({ path, state }) => [path, state]), [["a b.ts", "modified"], ["new.ts", "renamed"], ["c.ts", "new"]]);
	assert.equal(parseStatus("## No commits yet on trunk\0").branch, "trunk");
});

/** Runs `work` in a new repository, then removes it. */
async function inRepository(work: (root: string, git: (...args: string[]) => ReturnType<Shell["exec"]>, write: (path: string, text: string) => void) => Promise<void>): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "pi-git-"));
	const git = (...args: string[]) => shell.exec("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: root, timeout: 5000 });
	const write = (path: string, text: string) => {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	};
	try {
		assert.equal(await gitStatus(shell, root), undefined);
		await git("init", "-q", "-b", "main");
		await work(root, git, write);
	} finally {
		rmSync(root, { recursive: true });
	}
}

test("a real repository: counts, the GitHub name, and diffs from a folder inside it", () =>
	inRepository(async (root, git, write) => {
		write("src/a.ts", "one\ntwo\n");
		await git("add", ".");
		await git("commit", "-q", "-m", "first");
		await git("remote", "add", "origin", "git@github.com:me/app.git");
		write("src/a.ts", "one\n2\nthree\n");
		write("new/b.txt", "hello\n");
		const status = (await gitStatus(shell, join(root, "src")))!;
		assert.equal(status.github, "me/app");
		assert.deepEqual(status.files, [{ path: "src/a.ts", state: "modified", added: 2, removed: 1 }, { path: "new/b.txt", state: "new" }]);
		assert.match(await gitDiff(shell, join(root, "src"), status.files[0]!), /-two\n\+2\n\+three/);
		assert.match(await gitDiff(shell, join(root, "src"), status.files[1]!), /\+hello/);
	}));

test("a renamed file shows only what changed in it", () =>
	inRepository(async (root, git, write) => {
		write("a.ts", "1\n2\n3\n4\n5\n6\n");
		write("z.ts", "z\n");
		await git("add", ".");
		await git("commit", "-q", "-m", "first");
		await git("mv", "a.ts", "b.ts");
		write("b.ts", "1\n2\n3\n4\n5\nsix\n");
		write("z.ts", "zz\n");
		const { files } = (await gitStatus(shell, root))!;
		assert.deepEqual(files, [
			{ path: "b.ts", from: "a.ts", state: "renamed", added: 1, removed: 1 },
			{ path: "z.ts", state: "modified", added: 1, removed: 1 },
		]);
		assert.match(await gitDiff(shell, root, files[0]!), /rename from a\.ts\nrename to b\.ts[\s\S]*-6\n\+six/);
	}));

test("every kind of merge conflict is one", () =>
	inRepository(async (root, git, write) => {
		write("both.ts", "1\n");
		write("gone.ts", "1\n");
		await git("add", ".");
		await git("commit", "-q", "-m", "first");
		await git("checkout", "-q", "-b", "other");
		write("both.ts", "2\n");
		write("new.ts", "2\n");
		await git("rm", "-q", "gone.ts");
		await git("add", ".");
		await git("commit", "-q", "-m", "other");
		await git("checkout", "-q", "main");
		for (const path of ["both.ts", "new.ts", "gone.ts"]) write(path, "3\n");
		await git("add", ".");
		await git("commit", "-q", "-m", "ours");
		await git("merge", "other");
		assert.deepEqual((await gitStatus(shell, root))!.files.map(({ path, state }) => [path, state]).sort(), [["both.ts", "conflict"], ["gone.ts", "conflict"], ["new.ts", "conflict"]]);
	}));

test("diffs work before the first commit", () =>
	inRepository(async (root, git, write) => {
		write("a.ts", "one\n");
		await git("add", ".");
		const { branch, files } = (await gitStatus(shell, root))!;
		assert.equal(branch, "main");
		assert.match(await gitDiff(shell, root, files[0]!), /\+one/);
	}));

test("a new folder that is a repository itself is not looked into", () =>
	inRepository(async (root, git, write) => {
		write("inner/a.ts", "one\n");
		await git("init", "-q", "inner");
		const { files } = (await gitStatus(shell, root))!;
		assert.deepEqual(files, [{ path: "inner/", state: "new" }]);
		assert.match(await gitDiff(shell, root, files[0]!), /repository of its own/);
	}));

test("looking does not touch the index", () =>
	inRepository(async (root, git, write) => {
		write("a.ts", "one\n");
		await git("add", ".");
		await git("commit", "-q", "-m", "first");
		utimesSync(join(root, "a.ts"), 2e9, 2e9); // Git would note the new time.
		const { ino } = statSync(join(root, ".git/index"));
		await gitStatus(shell, root);
		assert.equal(statSync(join(root, ".git/index")).ino, ino);
	}));
