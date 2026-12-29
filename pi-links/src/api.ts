/** What other extensions get. */
export interface Links {
	/** Last mentioned first. */
	links: Link[];
}

export type Service = "github" | "jira" | "linear" | "notion";
export type LinkState = "open" | "done" | "closed" | "draft";

export interface Link {
	service: Service;
	url: string;
	/** "app #12", "ENG-7 fix the race" */
	label: string;
	/** Of pull requests and issues, once GitHub has said. */
	title?: string;
	state?: LinkState;
}
