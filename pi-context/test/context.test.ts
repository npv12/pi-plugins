import assert from "node:assert/strict";
import test from "node:test";
import { instructionFiles } from "../src/instructions.ts";
import { contextParts } from "../src/parts.ts";
import { skillsIn } from "../src/skills.ts";
import { sumUsage } from "../src/usage.ts";

const reply = (usage: object, extra = {}) => ({ type: "message", message: { role: "assistant", usage, ...extra } });

test("cache rate covers all inbound tokens and is unknown without cache activity", () => {
	assert.equal(sumUsage([reply({ input: 10, cacheRead: 80, cacheWrite: 10 })]).cacheRate, 0.8);
	assert.equal(sumUsage([reply({ input: 10, output: 5 })]).cacheRate, null);
});

test("speed comes from the latest reply that finished", () => {
	assert.equal(sumUsage([reply({ output: 100 }, { durationMs: 2000 }), reply({ output: 900 }, { durationMs: 1000, stopReason: "aborted" })]).rate, 50);
});

test("context is split by kind, scaled to the reported total, largest first", () => {
	const parts = contextParts({
		cwd: "/w",
		systemPrompt: "You help.\n\n<rules>\nBe kind.\n</rules>\n\n<project_context>\nIntro\n\n<project_instructions path=\"/w/AGENTS.md\">\nRules\n</project_instructions>\n</project_context>\n\n<skills>\nUse them.\n<available_skills>\n  <skill>\n    <name>pdf</name>\n  </skill>\n</available_skills>\n</skills>",
		tools: [{ name: "read", description: "Read a file", parameters: {} }],
		messages: [
			{ role: "system", content: "", sections: {} },
			{ role: "user", content: "Hi" },
			{ role: "user", content: [{ type: "text", text: "A longer question" }] },
			{ role: "assistant", content: [{ type: "thinking", thinking: "Hm" }, { type: "text", text: "Sure" }, { type: "toolCall", id: "1", name: "read", arguments: { path: "/w/a.ts" } }] },
			{ role: "toolResult", toolCallId: "1", content: [{ type: "text", text: "code" }] },
			{ role: "bashExecution", command: "ls", output: "x", excludeFromContext: true },
		],
		reported: 1000,
	});
	const names = Object.fromEntries(parts.map(({ kind, pieces }) => [kind, pieces.map(({ name }) => name)]));
	assert.deepEqual(names, {
		system: ["introduction", "rules"],
		instructions: ["AGENTS.md"],
		skills: ["pdf", "how to use skills"],
		tools: ["read"],
		user: ["A longer question", "Hi"],
		replies: ["Sure"],
		thinking: ["Hm"],
		calls: ["read"],
		results: ["read"],
	});
	assert.deepEqual(parts.find(({ kind }) => kind === "results")!.pieces[0]!.call, { name: "read", args: { path: "/w/a.ts" } });
	assert.equal(Math.round(parts.reduce((sum, { tokens }) => sum + tokens, 0)), 1000);
});

test("instruction files are named from the working folder when they are inside it", () => {
	const file = (path: string) => `<project_instructions path="${path}">\nRules\n</project_instructions>`;
	assert.deepEqual(instructionFiles(`${file("/w/AGENTS.md")}\n${file("/home/me/AGENTS.md")}`, "/w").map(({ path }) => path), ["AGENTS.md", "/home/me/AGENTS.md"]);
});

test("skills count when you invoke them or the agent reads them", () => {
	const message = (role: string, content: unknown) => ({ type: "message", message: { role, content } });
	assert.deepEqual(
		skillsIn([
			message("user", '<skill name="pdf" location="/s/pdf/SKILL.md">\ntext\n</skill>'),
			message("assistant", [{ type: "toolCall", arguments: { path: "/s/design/SKILL.md" } }]),
		]),
		["pdf", "design"],
	);
});
