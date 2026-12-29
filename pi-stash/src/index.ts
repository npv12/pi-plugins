/** Ctrl+P puts the text in the text box aside, Ctrl+O brings the latest back. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Pi loads extensions again for `/new` and `/reload`. This outlives that, and ends with Pi. */
const kept = globalThis as { [key: symbol]: string[] | undefined };
const KEY = Symbol.for("pi-stash");

export default function piStash(pi: ExtensionAPI): void {
	const stash = (kept[KEY] ??= []);

	pi.registerShortcut("ctrl+p", {
		description: "Stash the text in the text box",
		handler: ({ ui }) => {
			const text = ui.getEditorText();
			if (!text.trim()) return;
			stash.push(text);
			ui.setEditorText("");
			ui.notify(`Stashed (${stash.length})`, "info");
		},
	});

	pi.registerShortcut("ctrl+o", {
		description: "Bring back the latest stashed text",
		handler: ({ ui }) => {
			const text = stash.pop();
			if (text === undefined) return ui.notify("Nothing stashed", "info");
			const typed = ui.getEditorText();
			ui.setEditorText(typed.trim() ? `${typed}\n${text}` : text);
		},
	});
}
