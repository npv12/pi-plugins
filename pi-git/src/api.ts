/** What other extensions get. */
export interface Git {
	/** Undefined outside a repository. */
	repository?: Repository;
}

export interface Repository {
	branch: string;
	/** "owner/name" on GitHub. */
	github?: string;
	/** Uncommitted ones. */
	files: GitFile[];
}

export interface GitFile {
	/** From the root of the repository. Ends with "/" for a new folder that is a repository itself. */
	path: string;
	/** The old path of a renamed file. */
	from?: string;
	state: "modified" | "new" | "added" | "deleted" | "renamed" | "conflict";
	/** Lines. Unknown for new and binary files. */
	added?: number;
	removed?: number;
}
