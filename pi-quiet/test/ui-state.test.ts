import test from "node:test";
import assert from "node:assert/strict";
import {
	cycleTab,
	defaultUiConfig,
	nextSidebarSelection,
	parseUiConfig,
} from "../src/state.ts";
import { argsSummary, errorSummary, gitStatusLabel, resultSummary, shortPath } from "../src/tool-summary.ts";

test("UI config defaults to Quiet with sidebar visible", () => {
	const { config } = parseUiConfig(undefined);
	assert.deepEqual(config, defaultUiConfig());
	assert.equal(config.verbosity, "quiet");
	assert.equal(config.sidebarVisible, true);
	assert.equal(config.sidebarTab, "overview");
});

test("UI config parses, clamps width, and recovers from bad JSON", () => {
	const parsed = parseUiConfig(
		JSON.stringify({ verbosity: "full", sidebarVisible: false, sidebarWidthPercent: 99, sidebarTab: "resources" }),
	);
	assert.equal(parsed.config.verbosity, "full");
	assert.equal(parsed.config.sidebarVisible, false);
	assert.equal(parsed.config.sidebarWidthPercent, 40);
	assert.equal(parsed.config.sidebarTab, "resources");
	const bad = parseUiConfig("{nope");
	assert.match(bad.warning ?? "", /Could not read/);
	assert.equal(bad.config.verbosity, "quiet");
});

test("sidebar tab and selection wrap safely", () => {
	assert.equal(cycleTab("overview", 1), "activity");
	assert.equal(cycleTab("activity", 1), "resources");
	assert.equal(cycleTab("resources", 1), "overview");
	assert.equal(cycleTab("overview", -1), "resources");
	assert.equal(nextSidebarSelection(0, 0, 1), 0);
	assert.equal(nextSidebarSelection(2, 3, 1), 0);
	assert.equal(nextSidebarSelection(0, 3, -1), 2);
});

test("tool summaries are compact and path-aware", () => {
	assert.equal(argsSummary("read", { path: "src/auth/session.ts" }), "src/auth/session.ts");
	assert.equal(argsSummary("bash", { command: "git status\n--short" }), "git status (+1 lines)");
	assert.equal(argsSummary("grep", { pattern: "refreshToken", path: "src" }), "/refreshToken/ in src");
	assert.equal(resultSummary("read", {}, { content: [{ type: "text", text: "a\nb\nc" }] }), "3 lines");
	assert.equal(resultSummary("grep", {}, { content: [{ type: "text", text: "a\n\nb" }] }), "2 matches");
	assert.equal(resultSummary("edit", {}, { details: { diff: "--- a\n+++ b\n+one\n-two\n+three" } }), "+2 -1");
});

test("tool errors stay visible and bounded", () => {
	const result = {
		isError: true,
		content: [{ type: "text", text: "ENOENT: no such file\nsecond line\nthird line" }],
	};
	assert.equal(errorSummary(result), "ENOENT: no such file · second line");
	assert.equal(resultSummary("read", {}, result), "ENOENT: no such file · second line");
});

test("git status labels and short paths", () => {
	assert.equal(gitStatusLabel("??"), "untracked");
	assert.equal(gitStatusLabel(" M"), "modified");
	assert.equal(gitStatusLabel("A "), "added");
	assert.equal(gitStatusLabel("D "), "deleted");
	assert.ok(shortPath("/tmp/foo/bar.txt", "/tmp/foo").endsWith("bar.txt"));
});
