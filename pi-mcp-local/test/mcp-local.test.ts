import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import piMcpLocal from "../src/index.ts";
import { loadLocalMcpFile } from "../src/load.ts";

test("loadLocalMcpFile parses valid servers, skips disabled entries, and reports invalid ones", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-mcp-local-"));
	try {
		assert.deepEqual(loadLocalMcpFile(dir).servers, []);

		mkdirSync(join(dir, ".pi"), { recursive: true });
		writeFileSync(
			join(dir, ".pi", "mcp.local.json"),
			JSON.stringify({
				mcpServers: {
					grafana: { command: "mcp-grafana", env: { GRAFANA_URL: "http://172.30.240.2:8080/grafana" } },
					off: { command: "nope", enabled: false },
					broken: { timeout: 10 },
				},
			}),
		);

		const loaded = loadLocalMcpFile(dir);
		assert.equal(loaded.servers.length, 1);
		assert.equal(loaded.servers[0]?.name, "grafana");
		assert.equal(loaded.errors.length, 1);
		assert.match(loaded.errors[0]!, /broken/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("piMcpLocal registers servers only in trusted projects and unregisters on shutdown", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-mcp-local-"));
	try {
		mkdirSync(join(dir, ".pi"), { recursive: true });
		writeFileSync(
			join(dir, ".pi", "mcp.local.json"),
			JSON.stringify({ mcpServers: { opensearch: { command: "opensearch-mcp-server-py" } } }),
		);

		const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
		const registered = new Map<string, unknown>();
		const pi = {
			on: (event: string, fn: (event: unknown, ctx: unknown) => void) => handlers.set(event, fn),
			registerMcpServer: (name: string, config: unknown) => registered.set(name, config),
			unregisterMcpServer: (name: string) => registered.delete(name),
		};
		piMcpLocal(pi as never);

		const makeCtx = (trusted: boolean) => ({
			cwd: dir,
			isProjectTrusted: () => trusted,
			ui: { notify: () => {} },
		});

		// Untrusted project: nothing registered.
		handlers.get("session_start")!({}, makeCtx(false));
		assert.equal(registered.size, 0);

		// Trusted project: registers opensearch.
		handlers.get("session_start")!({}, makeCtx(true));
		assert.deepEqual([...registered.keys()], ["opensearch"]);

		// Shutdown: cleans up.
		handlers.get("session_shutdown")!({}, makeCtx(true));
		assert.equal(registered.size, 0);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
