/** Titles and states of pull requests and issues, from the `gh` command when it is installed. */
import type { Link, LinkState } from "./api.ts";

/** The part of Pi's extension API this needs. */
export interface Shell {
	exec(command: string, args: string[], options: { cwd: string; timeout: number }): Promise<{ stdout: string; code: number }>;
}

export interface GithubItem {
	title: string;
	state: LinkState;
}

interface Reply {
	title: string;
	state: string;
	isDraft?: boolean;
	stateReason?: string;
}

/** Undefined for other links, or when `gh` cannot say. */
export async function githubItem(shell: Shell, cwd: string, url: string): Promise<GithubItem | undefined> {
	const kind = /\/(pull|issues)\/\d+$/.exec(url)?.[1];
	if (!kind) return undefined;
	const args = kind === "pull" ? ["pr", "view", url, "--json", "title,state,isDraft"] : ["issue", "view", url, "--json", "title,state,stateReason"];
	const { stdout, code } = await shell.exec("gh", args, { cwd, timeout: 5000 });
	return code === 0 ? parseItem(JSON.parse(stdout) as Reply, kind === "pull") : undefined;
}

export function parseItem({ title, state, isDraft, stateReason }: Reply, pull: boolean): GithubItem {
	if (state === "OPEN") return { title, state: isDraft ? "draft" : "open" };
	const done = pull ? state === "MERGED" : stateReason !== "NOT_PLANNED";
	return { title, state: done ? "done" : "closed" };
}

/** Looked up at the same time. */
const AT_ONCE = 5;

/** Remembers what GitHub said, and asks once per link. */
export class Github {
	private readonly shell: Shell;
	private readonly items = new Map<string, GithubItem | undefined>();

	constructor(shell: Shell) {
		this.shell = shell;
	}

	/** The links with what is known about them. */
	describe(links: readonly Link[]): Link[] {
		return links.map((link) => ({ ...link, ...this.items.get(link.url) }));
	}

	/** Asks about the links that are new, and tells after every few answers. */
	async learn(links: readonly Link[], cwd: string, learned: () => void): Promise<void> {
		const unknown = links.filter(({ service, url }) => service === "github" && !this.items.has(url));
		for (const { url } of unknown) this.items.set(url, undefined);
		for (let at = 0; at < unknown.length; at += AT_ONCE) {
			const items = await Promise.all(unknown.slice(at, at + AT_ONCE).map(async ({ url }) => {
				const item = await githubItem(this.shell, cwd, url).catch(() => undefined);
				this.items.set(url, item);
				return item;
			}));
			if (items.some((item) => item !== undefined)) learned();
		}
	}
}
