import assert from "node:assert/strict";
import test from "node:test";
import piStash from "../src/index.ts";

const box = { text: "" };
const ui = {
	getEditorText: () => box.text,
	setEditorText: (text: string) => void (box.text = text),
	notify() {},
};

/** Loads the plugin, as Pi does again for every session. */
function load(): (key: string) => void {
	const shortcuts = new Map<string, (ctx: unknown) => void>();
	piStash({
		registerShortcut: (key: string, { handler }: { handler: (ctx: unknown) => void }) => shortcuts.set(key, handler),
	} as never);
	return (key) => shortcuts.get(key)!({ ui });
}

test("the latest text comes back first, also in the next session", () => {
	const press = load();
	for (const text of ["one", "two\nlines", "  "]) {
		box.text = text;
		press("ctrl+p");
	}
	assert.equal(box.text, "  ", "nothing worth keeping stays where it is");
	box.text = "";
	const next = load();
	next("ctrl+o");
	assert.equal(box.text, "two\nlines");
	box.text = "typed";
	next("ctrl+o");
	assert.equal(box.text, "typed\none", "what you typed is kept");
	next("ctrl+o");
	assert.equal(box.text, "typed\none");
});
