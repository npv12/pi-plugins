/** What other extensions get. Plain data, and independent of how the library shapes its own. */

export interface Quota {
	/** One per provider and account, in the order set in the library's settings. */
	providers: ProviderQuota[];
}

export interface ProviderQuota {
	/** Unique in the list, for example "openai" or "openai (work)". */
	id: string;
	/** "OpenAI" */
	name: string;
	/** Account or plan, for example "Plus". */
	account?: string;
	/** It serves the model in use. */
	current: boolean;
	limits: Limit[];
	/** `id` of the limit that runs out first, or of the first one when none has a percentage. */
	tightest?: string;
	/** Why the last check failed, in a few words. `limits` then still has the last good ones. */
	problem?: string;
	/** When `limits` were fetched, in ms. */
	checkedAt?: number;
	checking: boolean;
}

export interface Limit {
	id: string;
	/** "5h", "Weekly", "Balance" */
	label: string;
	/** The period it covers: "5h", "7d", "30d". Balances and budgets have none. */
	window?: string;
	/** 0 to 100. Missing when the provider reports only a value. */
	percentLeft?: number;
	/** "$12.50 left", for limits without a percentage. */
	value?: string;
	/** In ms. */
	resetsAt?: number;
}
