import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { attachApp } from "../src/app/lifecycle.ts";
import {
  DEFAULT_CONFIG,
  TRANSCRIPT_MODES,
  Tabs,
  TranscriptMode,
  cycle,
  loadConfig,
  saveConfig,
  sidebarColumns,
} from "../src/core/config.ts";

test("config loads defaults, saves/reloads values, cycles modes, and clamps sidebar width", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-sano-config-"));
  try {
    const configPath = join(dir, "pi-sano.json");

    assert.deepEqual(loadConfig(configPath), DEFAULT_CONFIG);

    saveConfig(configPath, {
      ...DEFAULT_CONFIG,
      mode: TranscriptMode.Full,
      tab: Tabs.Activity,
      sidebarWidth: 48,
    });
    const loaded = loadConfig(configPath);
    assert.equal(loaded.mode, TranscriptMode.Full);
    assert.equal(loaded.tab, Tabs.Activity);
    assert.equal(loaded.sidebarWidth, 48);

    assert.equal(
      cycle(TRANSCRIPT_MODES, TranscriptMode.Full),
      TranscriptMode.Low
    );
    assert.equal(
      cycle(TRANSCRIPT_MODES, TranscriptMode.Low, -1),
      TranscriptMode.Full
    );

    assert.equal(
      sidebarColumns({ ...DEFAULT_CONFIG, sidebarWidth: 500 }, 95),
      0
    );
    assert.equal(
      sidebarColumns({ ...DEFAULT_CONFIG, sidebarWidth: 500 }, 100),
      44
    );
    assert.equal(
      sidebarColumns({ ...DEFAULT_CONFIG, sidebarWidth: 500 }, 200),
      56
    );
    assert.equal(sidebarColumns({ ...DEFAULT_CONFIG, sidebar: false }, 200), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("attachApp saves a changed setting on close, and restores the header", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-sano-shell-"));
  try {
    const configPath = join(dir, "pi-sano.json");
    const handlers = new Map<
      string,
      (event: unknown, ctx: ExtensionContext) => void
    >();
    const shortcuts = new Map<string, () => void>();

    const pi = {
      on: (
        event: string,
        fn: (event: unknown, ctx: ExtensionContext) => void
      ) => {
        handlers.set(event, fn);
        return () => {};
      },
      registerShortcut: (key: string, opts: { handler: () => void }) => {
        shortcuts.set(key, opts.handler);
      },
    } as unknown as ExtensionAPI;

    attachApp(pi, { configPath });

    const restored: string[] = [];

    const session = {
      mode: "tui",
      ui: {
        setHeader: (fn: unknown) => {
          if (fn === undefined) restored.push("header");
        },
      },
    } as unknown as ExtensionContext;

    handlers.get("session_start")?.({}, session);

    // Shortcut queues debounced config save; shutdown flushes it immediately and restores UI hooks.
    shortcuts.get("ctrl+shift+v")?.();
    handlers.get("session_shutdown")?.({}, session);

    assert.deepEqual(restored.sort(), ["header"]);
    const persisted = JSON.parse(readFileSync(configPath, "utf8")) as {
      mode: string;
    };
    assert.equal(persisted.mode, TranscriptMode.Medium);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
