import test from "node:test";
import assert from "node:assert/strict";
import {
	collectUsage,
	contextBreakdown,
	cycleVerbosity,
	emptyUsage,
	formatDuration,
	formatPercent,
	formatRate,
	formatTokens,
	normalizeVerbosity,
	renderMeter,
	sidebarPercentFromColumns,
	sidebarWidthFor,
} from "../src/metrics.ts";

test("cache hit rate uses all inbound tokens as the denominator", () => {
	const usage = collectUsage([
		{
			id: "a1",
			type: "message",
			message: {
				role: "assistant",
				stopReason: "stop",
				durationMs: 2000,
				timestamp: 10,
				usage: { input: 100, output: 40, cacheRead: 900, cacheWrite: 100, cost: { total: 0.01 } },
			},
		},
		{
			id: "a2",
			type: "message",
			message: {
				role: "assistant",
				stopReason: "stop",
				durationMs: 1000,
				timestamp: 20,
				usage: { input: 50, output: 20, cacheRead: 450, cacheWrite: 0, cost: { total: 0.005 } },
			},
		},
	]);
	assert.equal(usage.uncached, 150);
	assert.equal(usage.cacheRead, 1350);
	assert.equal(usage.cacheWrite, 100);
	assert.equal(usage.input, 1600);
	assert.equal(usage.output, 60);
	assert.equal(usage.total, 1660);
	assert.equal(usage.cacheRate, 1350 / 1600);
	assert.equal(usage.timedReplies, 2);
	assert.equal(usage.lastRate, 20);
	assert.equal(usage.peakRate, 20);
	assert.ok(Math.abs((usage.avgRate ?? 0) - 60 / 3) < 1e-9);
});

test("missing provider usage stays unknown and never becomes fabricated zero", () => {
	const usage = collectUsage([
		{ id: "u1", type: "message", message: { role: "assistant", stopReason: "stop", durationMs: 1000, usage: { input: 10, output: 5 } } },
	]);
	assert.equal(usage.uncached, 10);
	assert.equal(usage.output, 5);
	assert.equal(usage.cacheRead, null);
	assert.equal(usage.cacheWrite, null);
	assert.equal(usage.cost, null);
	assert.equal(usage.input, null);
	assert.equal(usage.cacheRate, null);
	assert.equal(usage.avgRate, 5);
	assert.deepEqual(emptyUsage().cacheRate, null);
});

test("aborted and error replies are excluded from throughput", () => {
	const usage = collectUsage([
		{ id: "a", type: "message", message: { role: "assistant", stopReason: "aborted", durationMs: 1000, usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } } } },
		{ id: "b", type: "message", message: { role: "assistant", stopReason: "error", durationMs: 1000, usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } } } },
	]);
	assert.equal(usage.timedReplies, 0);
	assert.equal(usage.avgRate, null);
	assert.equal(usage.lastRate, null);
});

test("context breakdown is explicitly approximate", () => {
	const breakdown = contextBreakdown({
		systemPrompt: "12345678",
		messages: [{ any: true }, { any: true }],
		toolsJson: "1234567890123456",
		estimateMessage: () => 11,
	});
	assert.deepEqual(breakdown, { system: 2, messages: 22, tools: 4, total: 28, approximate: true });
});

test("sidebar width responds to narrow terminals and stays within bounds", () => {
	assert.equal(sidebarWidthFor(80, true, 24), 0);
	assert.equal(sidebarWidthFor(140, false, 24), 0);
	const width = sidebarWidthFor(140, true, 24);
	assert.ok(width >= 26 && width <= 36);
	const clamped = sidebarWidthFor(400, true, 90);
	assert.ok(clamped <= 36);
	assert.equal(sidebarWidthFor(100, true, 24) >= 26, true);
	assert.equal(sidebarPercentFromColumns(140, 34), 24);
});

test("verbosity cycles Quiet -> Folded -> Full and defaults to Quiet", () => {
	assert.equal(normalizeVerbosity(undefined), "quiet");
	assert.equal(normalizeVerbosity("folded"), "quiet");
	assert.equal(cycleVerbosity("quiet"), "compact");
	assert.equal(cycleVerbosity("compact"), "full");
	assert.equal(cycleVerbosity("full"), "quiet");
});

test("meters and formatters handle unknown values", () => {
	assert.equal(renderMeter(null, 4), "░░░░");
	assert.equal(renderMeter(0.5, 4), "██░░");
	assert.equal(renderMeter(1, 4), "████");
	assert.equal(formatTokens(null), "—");
	assert.equal(formatTokens(1234), "1.2k");
	assert.equal(formatTokens(1_200_000), "1.2M");
	assert.equal(formatRate(null), "—");
	assert.equal(formatRate(68.2), "68.2 t/s");
	assert.equal(formatPercent(null), "—");
	assert.equal(formatPercent(0.991, 1), "99.1%");
	assert.equal(formatDuration(1600), "1.6s");
	assert.equal(formatDuration(62_000), "1m 2s");
});
