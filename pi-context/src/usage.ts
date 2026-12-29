/** Token, cache, cost and speed totals for a conversation. */
import type { Usage } from "./api.ts";

export interface UsageEntry {
	type: string;
	usage?: RawUsage;
	message?: { role: string; usage?: RawUsage; durationMs?: number; stopReason?: string };
}
type RawUsage = Partial<Record<"input" | "output" | "cacheRead" | "cacheWrite", number>> & { cost?: { total?: number } };

export function sumUsage(entries: readonly UsageEntry[]): Usage {
	const sum: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, cacheRate: null, rate: null };
	for (const { usage: own, message } of entries) {
		const usage = message?.usage ?? own;
		if (!usage) continue;
		for (const key of ["input", "output", "cacheRead", "cacheWrite"] as const) sum[key] += usage[key] ?? 0;
		sum.cost += usage.cost?.total ?? 0;
		const failed = message?.stopReason === "error" || message?.stopReason === "aborted";
		if (message?.role === "assistant" && message.durationMs && usage.output && !failed) sum.rate = usage.output / (message.durationMs / 1000);
	}
	const cached = sum.cacheRead + sum.cacheWrite;
	if (cached > 0) sum.cacheRate = sum.cacheRead / (sum.input + cached);
	return sum;
}
