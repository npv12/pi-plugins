import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

function sourceFiles(dir: string): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
		else if (name.endsWith(".ts")) out.push(path);
	}
	return out;
}

test("UI extension registers no model-facing tools, prompts, messages, or MCP servers", () => {
	const source = sourceFiles(srcDir)
		.map((path) => readFileSync(path, "utf8"))
		.join("\n");
	assert.equal(/registerTool\s*\(/.test(source), false, "must not register LLM tools");
	assert.equal(/registerMcpServer\s*\(/.test(source), false, "must not register MCP servers");
	assert.equal(/sendMessage\s*\(/.test(source), false, "must not inject messages");
	assert.equal(/before_agent_start/.test(source), false, "must not modify prompts before the agent starts");
	assert.equal(/event\.systemPrompt/.test(source), false, "must not replace the system prompt");
});

test("package has no runtime dependencies and exposes only extension + theme resources", () => {
	const pkg = JSON.parse(readFileSync(join(srcDir, "..", "package.json"), "utf8")) as {
		dependencies?: Record<string, string>;
		pi?: { extensions?: string[]; themes?: string[] };
	};
	assert.equal(pkg.dependencies, undefined);
	assert.deepEqual(pkg.pi?.extensions, ["./src/index.ts"]);
	assert.deepEqual(pkg.pi?.themes, ["./themes/*.json"]);
});
