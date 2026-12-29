import assert from "node:assert/strict";
import test from "node:test";
import { Github, parseItem } from "../src/github.ts";
import { findLinks as byId, linksIn } from "../src/links.ts";

const findLinks = (text: string) => [...byId(text).values()];
const found = (text: string) => findLinks(text).map(({ url, label }) => [url, label]);
const message = (role: string, content: unknown) => ({ type: "message", message: { role, content } });

test("links are recognized, cleaned and not repeated", () => {
	const text = "See (https://github.com/o/app/pull/12/files?x=1), https://github.com/o/app/pull/12, https://x.atlassian.net/browse/ab-3 https://linear.app/t/issue/ENG-7/fix-the-race https://github.com/o/app https://github.com.evil.io/o/app/pull/1";
	assert.deepEqual(findLinks(text).map(({ url, label }) => [url, label]), [
		["https://github.com/o/app/pull/12", "app #12"],
		["https://x.atlassian.net/browse/ab-3", "AB-3"],
		["https://linear.app/t/issue/ENG-7/fix-the-race", "ENG-7 fix the race"],
	]);
});

test("they come from what you and the agent said, last mentioned first", () => {
	const links = linksIn([
		message("user", '<skill name="pdf" location="/s/pdf/SKILL.md">\nhttps://github.com/a/b/pull/1\n</skill>\n\nhttps://github.com/a/b/pull/2'),
		message("toolResult", [{ type: "text", text: "https://github.com/a/b/pull/9" }]),
		message("assistant", [{ type: "text", text: "https://github.com/a/b/pull/3" }]),
		message("user", "https://github.com/a/b/pull/2"),
	]);
	assert.deepEqual(links.map(({ label }) => label), ["b #2", "b #3"]);
});

const PAGE = "0123456789abcdef0123456789abcdef";

test("a Markdown link with an address as its text is one link", () => {
	const linear = "https://linear.app/t/issue/ENG-7/fix-it";
	assert.deepEqual(found(`[${linear}](${linear})`), [[linear, "ENG-7 fix it"]]);
	const notion = `https://www.notion.so/w/My-Page-${PAGE}`;
	assert.deepEqual(found(`[${notion}](${notion})`), [[notion, "My Page"]]);
});

test("one thing is listed once, whatever its address, and keeps its title", () => {
	const linksOf = (...texts: string[]) => linksIn(texts.map((text) => message("user", text))).map(({ label }) => label);
	assert.deepEqual(linksOf("https://linear.app/t/issue/ENG-7", "https://linear.app/t/issue/eng-7/fix-it", "https://linear.app/t/issue/ENG-7"), ["ENG-7 fix it"]);
	assert.deepEqual(linksOf("https://github.com/O/app/pull/5", "https://github.com/o/app/issues/5"), ["app #5"]);
	assert.deepEqual(linksOf(`https://notion.so/${PAGE}`, `https://www.notion.so/w/Plan-${PAGE}?pvs=4`, `https://notion.so/${PAGE}`), ["Plan"]);
	assert.deepEqual(linksOf("https://x.atlassian.net/browse/AB-9", "https://x.atlassian.net/jira/software/projects/AB/boards/1?selectedIssue=AB-9"), ["AB-9"]);
});

test("different things stay apart", () => {
	assert.equal(findLinks("https://github.com/o/app/pull/5 https://github.com/me/app/pull/5 https://github.com/o/app/actions/runs/5 https://x.atlassian.net/browse/AB-9 https://y.atlassian.net/browse/AB-9 https://linear.app/t/issue/AB-9").length, 6);
});

test("board tickets, www, accents, and Notion pages that are not documents", () => {
	assert.deepEqual(found("https://x.atlassian.net/jira/software/projects/AB/boards/1?view=a&selectedIssue=AB-9"), [["https://x.atlassian.net/browse/AB-9", "AB-9"]]);
	assert.deepEqual(found("https://www.github.com/o/app/pull/1"), [["https://github.com/o/app/pull/1", "app #1"]]);
	assert.equal(found(`https://www.notion.so/Caf%C3%A9-plan-${PAGE}`)[0]![1], "Caf\u00e9 plan");
	assert.equal(found(`https://www.notion.so/100%-done-${PAGE}`)[0]![1], "100% done");
	assert.equal(found(`https://www.notion.so/a%1B%5B2Jb%0Ac-${PAGE}`)[0]![1], "a[2Jbc");
	assert.deepEqual(found("https://www.notion.com/pricing"), []);
});

test("states are the ones GitHub shows", () => {
	assert.equal(parseItem({ title: "", state: "OPEN", isDraft: true }, true).state, "draft");
	assert.equal(parseItem({ title: "", state: "CLOSED" }, true).state, "closed");
	assert.equal(parseItem({ title: "", state: "CLOSED", stateReason: "COMPLETED" }, false).state, "done");
});

test("GitHub is asked once per link, and a failure leaves the label", async () => {
	const asked: string[] = [];
	const github = new Github({
		exec: async (_command, args) => {
			asked.push(args[2]!);
			return args[2]!.endsWith("/1") ? { code: 0, stdout: '{"title":"Fix","state":"MERGED"}' } : { code: 1, stdout: "" };
		},
	});
	const links = findLinks("https://github.com/a/b/pull/1 https://github.com/a/b/issues/2 https://x.atlassian.net/browse/AB-3");
	let told = 0;
	await github.learn(links, "/", () => told++);
	await github.learn(links, "/", () => told++);
	assert.equal(asked.length, 2);
	assert.equal(told, 1);
	assert.deepEqual(github.describe(links).map(({ title, state }) => [title, state]), [["Fix", "done"], [undefined, undefined], [undefined, undefined]]);
});
