/** Skills that were loaded: Pi puts one you invoke in front of your message, and the agent reads its file. */
interface Entry {
	type: string;
	message?: { role: string; content?: unknown };
}

interface Block {
	type: string;
	text?: string;
	arguments?: Record<string, unknown>;
}

export function skillsIn(entries: readonly Entry[]): string[] {
	const skills = new Set<string>();
	for (const { message } of entries) {
		if (message?.role !== "user" && message?.role !== "assistant") continue;
		const blocks: Block[] = typeof message.content === "string" ? [{ type: "text", text: message.content }] : ((message.content as Block[] | undefined) ?? []);
		for (const { type, text = "", arguments: args } of blocks) {
			const invoked = type === "text" && /^<skill name="([^"]+)"/.exec(text);
			if (invoked) skills.add(invoked[1]!);
			const read = type === "toolCall" && /([^/\\]+)[/\\]SKILL\.md$/.exec(String(args?.path ?? args?.file_path ?? ""));
			if (read) skills.add(read[1]!);
		}
	}
	return [...skills];
}
