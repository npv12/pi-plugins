/** Checks the providers, keeps the answer current, and tells when it changes. */
import type { Quota } from "./api.ts";
import { loadLibrary, type Library, type LoadedSettings, type QuotaProvider, type QuotaSnapshot, type QuotaStore, type SessionModel } from "./library.ts";
import { libraryName, piLogins, type PiLogins } from "./logins.ts";
import { toQuota } from "./shape.ts";

/** How often to look for providers that are due. The library decides how often each one really is. */
const POLL = 60_000;

export interface Setup {
	cwd: string;
	model(): SessionModel;
	logins: PiLogins;
	/** Names of the providers Pi is signed in to. */
	piProviders(): string[];
	changed(quota: Quota): void;
	/** For tests. */
	providers?: readonly QuotaProvider[];
}

/** The library also finds keys on its own. Only providers Pi is signed in to may use them. */
const serves = ({ id, matchesCurrentModel }: QuotaProvider, name: string): boolean => id === name || (matchesCurrentModel?.(`${name}/any`) ?? false);

export class Quotas {
	private readonly setup: Setup;
	private readonly library: Library;
	private readonly store: QuotaStore;
	private readonly stop: Array<() => void>;
	/** Used until the last check has ended. */
	private readonly unbind: Array<() => void>;
	private readonly settings: LoadedSettings;
	private last = "";
	private closed = false;

	static async open(setup: Setup): Promise<Quotas> {
		return new Quotas(setup, await loadLibrary());
	}

	private constructor(setup: Setup, library: Library) {
		this.setup = setup;
		this.library = library;
		this.settings = { path: "", exists: false, settings: library.defaultSettings(), issues: [], fromFile: [], notRead: [] };
		this.store = library.createQuotaStore({
			source: (model) => {
				const names = setup.piProviders();
				return library.loadProviderSource(
					{
						listProviderIds: async () => names.map(libraryName),
						workspaceRoot: setup.cwd,
						locationDirectory: setup.cwd,
						settings: () => this.settings,
						providers: () => setup.providers ?? library.allProviders().filter((provider) => names.some((name) => serves(provider, libraryName(name)))),
					},
					model,
				);
			},
			file: null, // Results stay in memory.
			log: () => {}, // Printing would draw over the terminal. Problems are part of the answer.
		});
		const timer = setInterval(() => void this.refresh("poll"), POLL);
		timer.unref();
		this.unbind = [library.bindCredentialSource(piLogins(setup.logins)), library.usePricingSettings(() => this.settings.settings.providers.pricing)];
		// The news comes without the model in use, so it only says that something changed.
		this.stop = [() => clearInterval(timer), this.store.subscribe(() => void this.announce())];
	}

	/** What is known now. Providers that are due are asked in the background. */
	async get(): Promise<Quota> {
		return this.shape(await this.store.snapshot({ model: this.setup.model() }));
	}

	/** "poll" and "turn" ask only the providers that are due; "manual" asks all. */
	async refresh(reason: "poll" | "turn" | "manual"): Promise<Quota | undefined> {
		if (this.closed) return undefined;
		try {
			const quota = this.shape(await this.store.refresh({ reason, model: this.setup.model() }));
			this.tell(quota);
			return quota;
		} catch (error) {
			if (reason === "manual" && !this.closed) throw error;
			return undefined; // The next poll tries again.
		}
	}

	/** Nothing is told from here on. It resolves once checks that were running have ended. */
	async close(): Promise<void> {
		this.closed = true;
		for (const stop of this.stop) stop();
		await this.store.dispose();
		// Without logins the library would print a warning over the terminal.
		for (const unbind of this.unbind) unbind();
	}

	private async announce(): Promise<void> {
		if (this.closed) return;
		const snapshot = await this.store.snapshot({ model: this.setup.model(), refresh: false }).catch(() => undefined);
		if (snapshot) this.tell(this.shape(snapshot));
	}

	private shape(snapshot: QuotaSnapshot): Quota {
		return toQuota(this.library, snapshot, this.settings);
	}

	private tell(quota: Quota): void {
		const text = JSON.stringify(quota);
		if (this.closed || text === this.last) return;
		this.last = text;
		this.setup.changed(quota);
	}
}
