/** AGENTS.md and similar files, found in the system prompt. */
import { isAbsolute, relative } from "node:path";

export interface InstructionFile {
	/** In full, or from the working folder when it is inside. */
	path: string;
	content: string;
}

const INSTRUCTIONS = /<project_instructions path="(.*?)">\n([\s\S]*?)\n<\/project_instructions>/g;

export function instructionFiles(systemPrompt: string, cwd: string): InstructionFile[] {
	return [...systemPrompt.matchAll(INSTRUCTIONS)].map(([, path = "", content = ""]) => ({ path: inside(path, cwd), content }));
}

/** Paths inside the working folder are shown from it. */
function inside(path: string, cwd: string): string {
	const from = isAbsolute(path) ? relative(cwd, path) : path;
	return from && !from.startsWith("..") ? from : path;
}
