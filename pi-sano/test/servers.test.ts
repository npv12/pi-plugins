import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { mock } from "node:test";

import { Servers } from "../src/data/servers.ts";

test("the state of each MCP server follows what Pi makes public", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-sano-mcp-"));
  const before = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const configure = (offDisabled: boolean) =>
      writeFileSync(
        join(dir, "mcp.json"),
        JSON.stringify({
          mcpServers: {
            "my-docs": {},
            broken: {},
            linear: {},
            off: offDisabled ? { enabled: false } : {},
          },
        })
      );
    configure(true);
    const attempt = (name: string) => {
      let resolve!: () => void;
      let reject!: (error: Error) => void;
      const ready = new Promise<void>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      return { namespace: { name }, ready, resolve, reject };
    };
    const docs = attempt("mcp__my_docs");
    const broken = attempt("mcp__broken");
    const linear = attempt("mcp__linear");
    let pending = [docs, broken, linear];
    let tools: object[] = [];
    let changes = 0;
    const servers = new Servers(
      {
        getMcpServers: () => [],
        getPendingNamespaces: () => pending,
        getAllTools: () => tools,
      } as never,
      () => changes++
    );
    const states = () =>
      Object.fromEntries(servers.all.map(({ name, state }) => [name, state]));
    servers.open({ cwd: dir, isProjectTrusted: () => false } as never);
    assert.deepEqual(states(), {
      "my-docs": "connecting",
      broken: "connecting",
      linear: "connecting",
      off: "disabled",
    });

    pending = [];
    tools = [
      { namespace: { name: "mcp__my_docs" }, exposure: "deferred" },
      { namespace: { name: "mcp__off" }, exposure: "hidden" },
    ];
    docs.resolve();
    broken.reject(new Error("spawn nope ENOENT"));
    linear.reject(new Error("it needs a sign-in (/mcp login linear)"));
    await new Promise(setImmediate);
    configure(false);
    mock.timers.tick(100);
    assert.deepEqual(states(), {
      "my-docs": "connected",
      broken: "failed",
      linear: "sign-in",
      off: "off",
    });
    mock.timers.tick(100);
    assert.equal(changes, 2, "only changes are drawn");

    const again = attempt("mcp__broken");
    pending = [again];
    mock.timers.tick(100);
    assert.equal(states().broken, "connecting");
    servers.close();
  } finally {
    mock.timers.reset();
    if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = before;
    rmSync(dir, { recursive: true });
  }
});
