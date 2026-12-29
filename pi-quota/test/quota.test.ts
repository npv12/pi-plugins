/** These use the real library with made-up providers, so a sync that breaks us fails here. */
import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { readCredentialRows } from "../node_modules/@slkiser/opencode-quota/dist/lib/opencode-auth.js";
import type { Quota } from "../src/api.ts";
import type { QuotaProvider } from "../src/library.ts";
import { piLogins, type PiLogin } from "../src/logins.ts";
import { Quotas } from "../src/quotas.ts";

const none = { stored: () => undefined, key: async () => undefined };
const row = (key: string, more: object) => ({ key, label: key, type: "quota", method: "remote_api", authority: "provider_reported", prominence: "primary", ...more });

function provider(id: string, fetch: () => { rows?: object[]; error?: string }): QuotaProvider {
	return {
		id,
		isAvailable: async () => true,
		cachePolicy: { kind: "account-neutral" },
		async fetch() {
			const { rows = [], error } = fetch();
			return { attempted: true, accounts: [{ name: id, rows, errors: error ? [{ message: error, facts: { code: "login_expired" } }] : [] }], debug: [] };
		},
	} as unknown as QuotaProvider;
}

async function open(providers: QuotaProvider[], model = { id: "gpt", providerID: "openai" }) {
	const told: Quota[] = [];
	const quotas = await Quotas.open({ cwd: "/", model: () => model, logins: none, piProviders: () => [], changed: (quota) => told.push(quota), providers });
	return { quotas, told, model };
}

test("limits, values and failures come out in plain words", async () => {
	const { quotas, told } = await open([
		provider("openai", () => ({ rows: [row("five_hour", { label: "5h", window: "five_hour", percentRemaining: 104, resetsAt: "2030-01-01T00:00:00.000Z" })] })),
		provider("deepseek", () => ({ rows: [row("balance", { type: "balance", amount: { decimal: "12.5", unit: { kind: "currency", code: "USD" } } })] })),
		provider("xai", () => ({ error: "expired" })),
	]);
	const { providers } = (await quotas.refresh("manual"))!;
	assert.deepEqual(providers.map(({ id, current }) => [id, current]), [["openai", true], ["deepseek", false], ["xai", false]]);
	assert.deepEqual({ ...providers[0]!.limits[0], id: undefined, value: undefined }, { id: undefined, value: undefined, label: "5h", window: "5h", percentLeft: 100, resetsAt: Date.UTC(2030, 0) });
	assert.match(providers[1]!.limits[0]!.value!, /12\.50 left$/);
	assert.equal(providers[2]!.problem, "Sign in again");
	assert.deepEqual(providers.map(({ tightest, limits }) => tightest === limits[0]?.id), [true, true, true]);
	assert.deepEqual(told.at(-1)!.providers.map(({ limits }) => limits.length), [1, 1, 0]);
	await quotas.close();
});

test("a failed check keeps the last limits, and another model moves the mark", async () => {
	let works = true;
	const { quotas, model } = await open([provider("openai", () => (works ? { rows: [row("weekly", { percentRemaining: 40 })] } : { error: "expired" })), provider("deepseek", () => ({ rows: [row("x", { percentRemaining: 1 })] }))]);
	await quotas.refresh("manual");
	works = false;
	model.providerID = "deepseek";
	const { providers } = (await quotas.refresh("manual"))!;
	assert.equal(providers[0]!.limits[0]!.percentLeft, 40);
	assert.equal(providers[0]!.problem, "Sign in again");
	assert.deepEqual(providers.map(({ current }) => current), [false, true]);
	await quotas.close();
	assert.equal(await quotas.refresh("poll"), undefined);
});

test("closing tells nothing more, and logins stay until the last check has ended", async (t) => {
	const warn = t.mock.method(console, "warn", () => {});
	let finish = () => {};
	const slow = provider("openai", () => ({ rows: [row("weekly", { percentRemaining: 40 })] }));
	const answer = slow.fetch;
	slow.fetch = async (...args) => {
		await new Promise<void>((resolve) => (finish = resolve));
		await readCredentialRows(["openai"]); // Prints when no logins are bound.
		return answer(...args);
	};
	const { quotas, told } = await open([slow]);
	const check = quotas.refresh("manual");
	await setTimeout(20);
	const closed = quotas.close();
	const before = told.length;
	finish();
	await Promise.all([check, closed]);
	assert.equal(told.length, before);
	assert.equal(warn.mock.callCount(), 0);
});

test("logins are Pi's, renewed by Pi, and without the refresh token", async () => {
	const stored: Record<string, PiLogin> = { "openai-codex": { type: "oauth", access: "old", refresh: "secret", expires: 40 }, deepseek: { type: "api_key", key: "$DEEPSEEK" }, xai: { type: "api_key", key: "$UNSET" } };
	const asked: string[] = [];
	const source = piLogins({
		stored: (name) => stored[name],
		async key(name) {
			asked.push(name);
			if (name === "openai-codex") stored[name] = { type: "oauth", access: "new", refresh: "secret", expires: 99 };
			return name === "deepseek" ? "key" : undefined;
		},
	}, () => 50);
	const read = async (integrationIds: string[], more = {}) => (await source.readRows({ integrationIds, ...more })).map(({ value }) => value);
	assert.deepEqual(await read(["openai"]), [{ type: "oauth", access: "new", expires: 99 }]);
	assert.deepEqual(await read(["openai"]), [{ type: "oauth", access: "new", expires: 99 }]);
	assert.deepEqual(asked, ["openai-codex"]);
	assert.deepEqual(await read(["deepseek", "xai", "openrouter"]), [{ type: "api", key: "key" }]);
	assert.deepEqual(await read(["deepseek", "openai"], { methods: ["key"] }), [{ type: "api", key: "key" }]);
});
