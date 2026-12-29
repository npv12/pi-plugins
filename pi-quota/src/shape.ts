/** From the library's snapshot to `api.ts`. */
import type { Limit, ProviderQuota, Quota } from "./api.ts";
import type { Library, LoadedSettings, QuotaSnapshot } from "./library.ts";

export function toQuota(library: Library, snapshot: QuotaSnapshot, { settings }: LoadedSettings, now = Date.now()): Quota {
	const checks = new Map(snapshot.providers.map((provider) => [provider.providerId, provider]));
	// The library's own rules for what is hidden, renamed and in which order.
	const groups = library.visibleGroups(snapshot, settings, "sidebar", settings.words);
	return {
		providers: groups.map((group): ProviderQuota => {
			const check = checks.get(group.providerId);
			const limits = group.rows.map(({ row, label }) => ({
				id: row.id,
				label,
				window: row.window && library.WINDOWS[row.window].short,
				percentLeft: row.percentRemaining === undefined ? undefined : Math.min(100, Math.max(0, row.percentRemaining)),
				value: row.percentRemaining === undefined ? library.rowValueText(row) : undefined,
				resetsAt: row.resetsAt ? Date.parse(row.resetsAt) : undefined,
			}));
			return {
				id: group.id,
				name: group.name,
				account: group.account,
				current: library.isCurrentGroup(snapshot, group),
				limits,
				tightest: tightest(limits)?.id,
				problem: library.errorWords(group, now),
				checkedAt: check?.okAtMs,
				checking: check?.refreshing ?? false,
			};
		}),
	};
}

function tightest(limits: readonly Limit[]): Limit | undefined {
	const left = ({ percentLeft = Infinity }: Limit) => percentLeft;
	return limits.reduce<Limit | undefined>((first, limit) => (!first || left(limit) < left(first) ? limit : first), undefined);
}
