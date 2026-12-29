import assert from "node:assert/strict";
import test from "node:test";
import { parseModel } from "../src/parse-model.ts";
import { EVERY_CHARS, EVERY_MS, Recaps, type Saved } from "../src/recaps.ts";
import { outputLength, transcriptOf, type Entry } from "../src/transcript.ts";

const text = (value: string) => ({ type: "text", text: value });
const says = (id: string, ...content: object[]): Entry => ({ type: "message", id, message: { role: "assistant", content } });
const user = (id: string, content: unknown): Entry => ({ type: "message", id, message: { role: "user", content } });

test("a transcript has requests, thoughts and tool inputs, but no tool outputs", () => {
	const entries: Entry[] = [
		user("1", [text("fix it")]),
		says("2", { type: "thinking", thinking: "hm" }, { type: "toolCall", name: "read", arguments: { path: "a" } }, text(" ")),
		{ type: "message", id: "3", message: { role: "toolResult", content: [text("secret output")] } },
		{ type: "compaction", id: "4", summary: "before" },
		{ type: "custom", id: "5" },
	];
	assert.deepEqual(transcriptOf(entries), { text: 'User: fix it\n\nThinking: hm\n\nTool input: read: {"path":"a"}\n\nSummary of earlier work: before', through: "4" });
	assert.equal(transcriptOf(entries, "2")?.text, "Summary of earlier work: before");
	assert.equal(transcriptOf(entries, "4"), undefined);
	assert.equal(transcriptOf(entries, "gone")?.through, "4");
});

test("long transcripts keep their start and end", () => {
	const { text: all } = transcriptOf([user("0", "START"), ...Array.from({ length: 20 }, (_, index) => says(`${index + 1}`, text("x".repeat(9_000)))), says("z", text("END"))])!;
	assert.equal(all.length, 24_000);
	assert.ok(all.startsWith("User: START") && all.endsWith("END"));
});

function setup(saved?: Saved) {
	const state = { now: 0, entries: [] as Entry[], prompts: [] as string[], saves: [] as Saved[], answers: [] as Array<{ resolve(text: string): void; reject(error: Error): void; signal: AbortSignal }> };
	const recaps = new Recaps({
		entries: () => state.entries,
		ask: (prompt, signal) => new Promise((resolve, reject) => {
			state.prompts.push(prompt);
			state.answers.push({ resolve, reject, signal });
		}),
		save: (each) => void state.saves.push(each),
		changed: () => {},
		now: () => state.now,
	}, saved);
	recaps.automatic = true;
	const work = (id: string, length: number) => {
		const entry = says(id, text(id.repeat(length)));
		state.entries.push(entry);
		recaps.count(entry.message!);
		recaps.step();
	};
	return { state, recaps, work };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("enough output or enough time leads to a recap of what is new", async () => {
	const { state, recaps, work } = setup();
	work("a", EVERY_CHARS - 1);
	assert.equal(state.prompts.length, 0);
	work("b", 1);
	assert.equal(recaps.recap.writing, true);
	state.answers[0]!.resolve("  Did\n a. ");
	await settle();
	assert.deepEqual(recaps.recap, { text: "Did a.", writing: false, problem: undefined, history: [{ text: "Did a.", at: 0 }] });
	assert.deepEqual(state.saves, [{ text: "Did a.", through: "b" }]);
	work("c", 5);
	state.now += EVERY_MS;
	work("d", 5);
	assert.match(state.prompts[1]!, /<<<PREVIOUS>>>\nDid a\.[\s\S]*Assistant: ccccc\n\nAssistant: ddddd\n<<<END/);
	assert.doesNotMatch(state.prompts[1]!, /aaa/);
});

test("nobody watching means no automatic recaps", () => {
	const { state, recaps, work } = setup();
	recaps.automatic = false;
	work("a", EVERY_CHARS);
	assert.equal(state.prompts.length, 0);
	recaps.generate();
	assert.equal(state.prompts.length, 1);
});

test("a failure keeps the last recap, and output written meanwhile leads to the next", async () => {
	const { state, recaps, work } = setup({ text: "Old.", through: "x" });
	work("a", EVERY_CHARS);
	work("b", EVERY_CHARS);
	assert.equal(state.prompts.length, 1);
	state.answers[0]!.reject(new Error("overloaded"));
	await settle();
	assert.equal(state.prompts.length, 2);
	assert.equal(recaps.recap.text, "Old.");
	state.answers[1]!.reject(new Error("overloaded"));
	await settle();
	assert.deepEqual(recaps.recap, { text: "Old.", writing: false, problem: "overloaded", history: [] });
	assert.equal(state.prompts.length, 2);
	assert.deepEqual(state.saves, []);
});

test("asking with nothing new covers everything, and asking again replaces the one being written", async () => {
	const { state, recaps } = setup({ text: "Old.", through: "a" });
	state.entries.push(says("a", text("work")));
	recaps.generate();
	assert.match(state.prompts[0]!, /<<<PREVIOUS>>>\nnone\n[\s\S]*Assistant: work/);
	recaps.generate();
	assert.equal(state.answers[0]!.signal.aborted, true);
	state.answers[0]!.resolve("Late.");
	state.answers[1]!.resolve("New.");
	await settle();
	assert.equal(recaps.recap.text, "New.");
	assert.deepEqual(state.saves, [{ text: "New.", through: "a" }]);
});

test("your request is kept when you invoke a skill, not the text of the skill", () => {
	const skill = `<skill name="pdf" location="/s/pdf/SKILL.md">\n${"Long text. ".repeat(500)}\n</skill>`;
	assert.equal(transcriptOf([user("1", [text(`${skill}\n\nMerge these`)])])!.text, "User: /skill:pdf\n\nMerge these");
});

test("models are named provider/id#thinking", () => {
	assert.deepEqual(parseModel("opencode-go/hy4-flash#none"), { provider: "opencode-go", id: "hy4-flash", thinking: "off" });
	assert.deepEqual(parseModel("openrouter/a/b#low"), { provider: "openrouter", id: "a/b", thinking: "low" });
	for (const wrong of ["hy4", "a/", "a/b#loud"]) assert.throws(() => parseModel(wrong), /Invalid recap model/);
	assert.equal(outputLength({ role: "user", content: "hello" }), 0);
});
