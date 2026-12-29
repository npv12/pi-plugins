/** GitHub, Jira, Linear and Notion links in text. Based on the rules of @npv12/opencode-links. */
import type { Link, Service } from "./api.ts";

interface Rule {
	service: Service;
	host: RegExp;
	/** Matched against the path and query. */
	path: RegExp;
	read(match: RegExpExecArray, url: URL): Found;
}

interface Found {
	/** The same for every address of one thing. */
	id: string;
	/** Without what does not matter, such as subpages and queries. */
	url: string;
	label: string;
}

const UNTITLED = "Untitled page";
const GITHUB = /^(www\.)?github\.com$/;

const RULES: readonly Rule[] = [
	{
		service: "github",
		host: GITHUB,
		path: /^\/([^/]+\/([^/]+))\/(?:pull|issues)\/(\d+)/,
		// Pull requests and issues share their numbers.
		read: ([path, repository, name, number]) => ({ id: `${repository}#${number}`, url: `https://github.com${path}`, label: `${name} #${number}` }),
	},
	{
		service: "github",
		host: GITHUB,
		path: /^\/([^/]+\/([^/]+))\/actions\/runs\/(\d+)/,
		read: ([path, repository, name, run]) => ({ id: `${repository} run ${run}`, url: `https://github.com${path}`, label: `${name} run ${run}` }),
	},
	{
		service: "jira",
		host: /\.atlassian\.net$|jira/,
		path: /^[^?]*\/browse\/([A-Z][A-Z0-9_]*-\d+)/i,
		read: ([path, key = ""], { origin }) => ({ id: `${origin} ${key}`, url: origin + path, label: key.toUpperCase() }),
	},
	{
		// A ticket opened on its board.
		service: "jira",
		host: /\.atlassian\.net$/,
		path: /[?&]selectedIssue=([A-Z][A-Z0-9_]*-\d+)/i,
		read: ([, key = ""], { origin }) => ({ id: `${origin} ${key}`, url: `${origin}/browse/${key}`, label: key.toUpperCase() }),
	},
	{
		service: "linear",
		host: /^linear\.app$/,
		path: /^\/([^/]+)\/issue\/([A-Z][A-Z0-9_]*-\d+)(?:\/([^/?]+))?/i,
		read: ([path, workspace, key = "", slug], { origin }) => ({ id: `${workspace} ${key}`, url: origin + path, label: `${key.toUpperCase()} ${words(slug)}`.trim() }),
	},
	{
		service: "notion",
		host: /(^|\.)notion\.(so|site|com)$/,
		path: /^[^?]*\/(?:([^/?]+)-)?([0-9a-f]{32})(?=$|\?)/i,
		read: ([path, slug, page = ""], { origin }) => ({ id: page, url: origin + path, label: words(slug) || UNTITLED }),
	},
];

/** By id, in the order they appear. */
export function findLinks(text: string): Map<string, Link> {
	const links = new Map<string, Link>();
	// A "]" ends an address, for Markdown links that have one as their text.
	for (const raw of text.match(/https:\/\/[^\s<>"'`\]]+/gi) ?? []) {
		const url = URL.parse(raw.replace(/[).,;:!?*_]+$/, ""));
		if (!url) continue;
		for (const { service, host, path, read } of RULES) {
			const match = host.test(url.hostname) ? path.exec(url.pathname + url.search) : null;
			if (!match) continue;
			const { id, ...link } = read(match, url);
			mention(links, `${service} ${id}`.toLowerCase(), { service, ...link });
			break;
		}
	}
	return links;
}

/** Moves it to the end. Of two addresses for one thing, the one that has its title stays. */
function mention(links: Map<string, Link>, id: string, link: Link): void {
	const known = links.get(id);
	links.delete(id);
	links.set(id, known && !saysMore(link, known) ? known : link);
}

const saysMore = (link: Link, known: Link): boolean => link.label !== UNTITLED && (known.label === UNTITLED || link.label.length > known.label.length);

/** "Fix-the-race" to "Fix the race" */
function words(slug = ""): string {
	const spaced = slug.replaceAll("-", " ").trim();
	try {
		return decodeURIComponent(spaced).replace(/\p{Cc}/gu, ""); // Control characters would upset the terminal.
	} catch {
		return spaced; // A stray "%".
	}
}

interface Block {
	type: string;
	text?: string;
}

export interface Entry {
	type: string;
	message?: { role: string; content?: unknown };
}

/** From your and the agent's words, last mentioned first. Not from tool output, or the text of a skill you invoked. */
export function linksIn(entries: readonly Entry[]): Link[] {
	const links = new Map<string, Link>();
	for (const { message } of entries) {
		if (message?.role !== "user" && message?.role !== "assistant") continue;
		const blocks: Block[] = typeof message.content === "string" ? [{ type: "text", text: message.content }] : ((message.content as Block[] | undefined) ?? []);
		for (const { type, text = "" } of blocks) {
			if (type !== "text") continue;
			for (const [id, link] of findLinks(text.replace(/^<skill name="[^"]+"[^>]*>[\s\S]*?\n<\/skill>/, ""))) mention(links, id, link);
		}
	}
	return [...links.values()].reverse();
}
