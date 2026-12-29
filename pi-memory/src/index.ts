import { join } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { perform, type Input } from "./actions.ts";
import { DESCRIPTION, instructions } from "./instructions.ts";
import { projectOf } from "./project.ts";
import { Search } from "./search.ts";
import { Store, TYPES } from "./store.ts";

const text = (description: string) => Type.Optional(Type.String({ description }));

export default function memory(pi: ExtensionAPI): void {
	const store = new Store(process.env.PI_MEMORY_DIR || join(getAgentDir(), "memory"));
	const search = new Search(store);

	// Pi sends only what changed since the last prompt, so edits to these files reach a running session.
	pi.on("before_agent_start", ({ systemPromptOptions: options }) => {
		const section = instructions(store, options.selectedTools?.includes("memory") ?? false);
		if (section) options.sections = { ...options.sections, memory: section };
	});

	pi.registerTool({
		name: "memory",
		label: "Memory",
		description: DESCRIPTION,
		promptSnippet: "Search, read and update long-term memory",
		// Parallel calls could otherwise edit the same file at once.
		executionMode: "sequential",
		parameters: Type.Object({
			action: StringEnum(["search", "read", "update"] as const),
			type: Type.Optional(StringEnum(TYPES)),
			query: text("search: words to look for"),
			max_results: Type.Optional(Type.Number({ description: "search: how many results, 8 by default" })),
			period: text("search: YYYY, YYYY-MM or YYYY-MM-DD"),
			entry: text("read: timestamp or heading of the part to read"),
			append: Type.Optional(Type.Boolean({ description: "update: true (default) adds content, false edits" })),
			content: text("append: Markdown to add; the timestamp is added for you"),
			oldString: text("edit: exact text to replace"),
			newString: text("edit: replacement; empty removes the text"),
			date: text("daily: YYYY-MM-DD, today by default"),
			projectName: text("project: another project's name"),
		}),
		async execute(_id, input, _signal, _onUpdate, ctx) {
			const result = await perform({ store, search, project: projectOf(ctx.cwd) }, input as Input);
			return { content: [{ type: "text", text: result }], details: undefined };
		},
	});
}
