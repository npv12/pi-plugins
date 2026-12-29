/** What other extensions get. */
export interface Shells {
	/** Commands that moved to the background, newest first. */
	shells: Shell[];
}

export interface Shell {
	id: string;
	command: string;
	status: "running" | "completed" | "error" | "stopped";
	startedAt: number;
	completedAt?: number;
	/** The end of it, so far while it runs. */
	output: string;
}
