/** What other extensions get. */
export interface Recap {
	/** The latest one. It stays while the next is written, and when that fails. */
	text?: string;
	writing: boolean;
	/** Why the last attempt failed. */
	problem?: string;
	/** Every recap of this session, oldest first. */
	history: Written[];
}

export interface Written {
	text: string;
	at: number;
}
