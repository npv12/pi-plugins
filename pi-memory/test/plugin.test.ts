/** The plugin in a made-up Pi: what the model is told, and what its tool does. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import memory from "../src/index.ts";

const dir = mkdtempSync(join(tmpdir(), "pi-memory-"));
after(() => rmSync(dir, { recursive: true }));
process.env.PI_MEMORY_DIR = dir;

interface Tool {
	parameters: { properties: Record<string, { enum?: string[] }> };
	execute(id: string, input: object, signal: undefined, onUpdate: undefined, ctx: object): Promise<{ content: Array<{ text: string }> }>;
}

function start() {
	let tool!: Tool;
	let before!: (event: object) => void;
	memory({ on: (_event: string, handler: typeof before) => (before = handler), registerTool: (each: Tool) => (tool = each) } as never);
	/** The memory part of the system prompt. */
	const told = (selectedTools: string[]): string | undefined => {
		const systemPromptOptions: { selectedTools: string[]; sections?: Record<string, string> } = { selectedTools, sections: { other: "kept" } };
		before({ systemPromptOptions });
		assert.equal(systemPromptOptions.sections!.other, "kept");
		return systemPromptOptions.sections!.memory;
	};
	return { tool, told };
}

test("the prompt has the profile, the folder, and the guide only with the tool", () => {
	const { told } = start();
	assert.equal(told([]), undefined);
	writeFileSync(join(dir, "USER.md"), "Likes tea.");
	assert.equal(told([]), "## USER.md\n\nLikes tea.");
	assert.match(told(["memory"])!, /Likes tea\.[^]*## Using memory/);
	mkdirSync(join(dir, "project"));
	writeFileSync(join(dir, "project/orbit.md"), "Uses pnpm");
	assert.ok(told([])!.includes(`Markdown files in ${dir}:`));
	writeFileSync(join(dir, "USER.md"), "Likes coffee.");
	assert.match(told([])!, /Likes coffee/);
});

test("the tool offers three actions, and works on the project it is used in", async () => {
	const { tool } = start();
	assert.deepEqual(tool.parameters.properties.action!.enum, ["search", "read", "update"]);
	assert.deepEqual(tool.parameters.properties.type!.enum, ["daily", "project", "user", "memory"]);
	const { content } = await tool.execute("1", { action: "read", type: "project" }, undefined, undefined, { cwd: "/nowhere/orbit" });
	assert.equal(content[0]!.text, "Uses pnpm");
});
