/**
 * The only file that knows where things are inside @slkiser/opencode-quota.
 * Its package exports just the OpenCode plugin, so the parts are imported by path.
 */
export type { QuotaProvider } from "../node_modules/@slkiser/opencode-quota/dist/lib/entries.js";
export type { QuotaSnapshot, SessionModel } from "../node_modules/@slkiser/opencode-quota/dist/core/types.js";
export type { QuotaStore } from "../node_modules/@slkiser/opencode-quota/dist/core/store.js";
export type { CredentialRow, CredentialSource } from "../node_modules/@slkiser/opencode-quota/dist/lib/opencode-auth.js";
export type { LoadedSettings } from "../node_modules/@slkiser/opencode-quota/dist/settings/index.js";

/** Loaded on first use, so sessions nobody asks about quota pay nothing. */
export async function loadLibrary() {
	try {
		const [store, source, windows, settings, auth, pricing, select, facts, format] = await Promise.all([
			import("../node_modules/@slkiser/opencode-quota/dist/core/store.js"),
			import("../node_modules/@slkiser/opencode-quota/dist/core/provider-source.js"),
			import("../node_modules/@slkiser/opencode-quota/dist/core/windows.js"),
			import("../node_modules/@slkiser/opencode-quota/dist/settings/index.js"),
			import("../node_modules/@slkiser/opencode-quota/dist/lib/opencode-auth.js"),
			import("../node_modules/@slkiser/opencode-quota/dist/lib/modelsdev-pricing.js"),
			import("../node_modules/@slkiser/opencode-quota/dist/view/select.js"),
			import("../node_modules/@slkiser/opencode-quota/dist/view/row-facts.js"),
			import("../node_modules/@slkiser/opencode-quota/dist/view/format.js"),
		]);
		return {
			createQuotaStore: store.createQuotaStore,
			loadProviderSource: source.loadProviderSource,
			allProviders: () => source.registeredProviders({} as Parameters<typeof source.registeredProviders>[0]),
			WINDOWS: windows.WINDOWS,
			defaultSettings: settings.defaultSettings,
			bindCredentialSource: auth.bindCredentialSource,
			usePricingSettings: pricing.usePricingSettings,
			visibleGroups: select.visibleGroups,
			isCurrentGroup: select.isCurrentGroup,
			errorWords: facts.errorWords,
			rowValueText: format.rowValueText,
		};
	} catch (error) {
		if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND" && !String(error).includes("Cannot find module")) throw error;
		throw new Error("pi-quota is not installed yet. Run `npm ci` in its folder, then /reload.");
	}
}

export type Library = Awaited<ReturnType<typeof loadLibrary>>;
