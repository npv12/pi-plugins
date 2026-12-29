import type {
  ExtensionAPI,
  ExtensionContext,
  KeybindingsManager,
  Theme,
  ThemeBg,
  ThemeColor,
} from "@earendil-works/pi-coding-agent";
import {
  CURSOR_MARKER,
  type EditorTheme,
  type TUI,
  type TuiMouseEvent,
  stripTerminalSequences,
  visibleWidth,
} from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { Composer } from "../src/app/composer.ts";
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
import { MouseButton, MouseEventType } from "../src/kit/index.ts";

function fakeTheme(tag = "default"): Theme {
  return {
    fg: (color: ThemeColor, text: string) => `<${tag}:${color}>${text}</>`,
    bg: (color: ThemeBg, text: string) => `[${tag}:${color}]${text}[]`,
    getBgAnsi: () => "",
    bold: (text: string) => `<b>${text}</b>`,
  } as unknown as Theme;
}

function fakeAnsiTheme(): Theme {
  const codes: Record<string, string> = {
    text: "\x1b[38;2;205;214;244m",
    muted: "\x1b[38;2;166;173;200m",
    dim: "\x1b[38;2;147;153;178m",
    accent: "\x1b[38;2;166;227;161m",
    success: "\x1b[38;2;166;227;161m",
    border: "\x1b[38;2;69;71;90m",
    bashMode: "\x1b[38;2;166;227;161m",
  };
  return {
    fg: (color: ThemeColor, text: string) =>
      `${codes[color] ?? "\x1b[37m"}${text}\x1b[39m`,
    bg: (_color: ThemeBg, text: string) => text,
    getBgAnsi: () => "",
    bold: (text: string) => `\x1b[1m${text}\x1b[22m`,
  } as unknown as Theme;
}

function mouse(overrides: Partial<TuiMouseEvent>): TuiMouseEvent {
  return {
    type: MouseEventType.Click,
    button: MouseButton.Left,
    x: 0,
    y: 0,
    screenX: 0,
    screenY: 0,
    width: 80,
    height: 1,
    shift: false,
    alt: false,
    ctrl: false,
    ...overrides,
  };
}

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

test("Composer renders a rounded box, preserves CURSOR_MARKER, tints bash mode, and shows the spinner", () => {
  const theme = fakeAnsiTheme();
  const tui = {
    requestRender() {},
    terminal: { columns: 80, rows: 24 },
  } as unknown as TUI;
  const editorTheme: EditorTheme = {
    borderColor: (s) => s,
    selectList: {
      selectedPrefix: (s) => s,
      selectedText: (s) => s,
      description: (s) => s,
      scrollInfo: (s) => s,
      noMatch: (s) => s,
    },
  };
  const keys = { matches: () => false } as unknown as KeybindingsManager;

  const composer = new Composer(tui, editorTheme, keys, () => theme);
  composer.focused = true;

  const emptyLines = composer.render(60);
  assert.equal(emptyLines.length, 3);
  for (const line of emptyLines) assert.equal(visibleWidth(line), 60);
  assert.ok(stripTerminalSequences(emptyLines[0]!).startsWith(" ╭──"));
  assert.ok(stripTerminalSequences(emptyLines[0]!).endsWith("──╮ "));
  assert.ok(stripTerminalSequences(emptyLines[2]!).startsWith(" ╰──"));
  assert.ok(stripTerminalSequences(emptyLines[2]!).endsWith("──╯ "));
  assert.ok(
    emptyLines[1]!.includes(CURSOR_MARKER),
    "CURSOR_MARKER must survive placeholder rendering"
  );
  assert.ok(
    stripTerminalSequences(emptyLines[1]!).includes("Describe a change")
  );

  composer.setText("hello world");
  const typedLines = composer.render(60);
  const body = stripTerminalSequences(typedLines[1]!);
  assert.ok(body.startsWith(" │ › hello world"));
  assert.ok(body.endsWith(" │ "));

  // Clicking a letter puts the cursor on it.
  composer.handleMouse(mouse({ x: 7, y: 1, width: 60 }));
  assert.equal(composer.getCursor().col, 2);

  // The spinner replaces the ›, without Pi's "Working" text. Other statuses keep theirs.
  const status = (kind: string) =>
    ({
      kind,
      renderSpinnerInBorder: () => "*",
      renderInBorder: () => `* ${kind} text`,
    }) as unknown as Parameters<Composer["setWorkingStatusIndicator"]>[0];
  const shown = () =>
    composer.render(60).map((line) => stripTerminalSequences(line));
  composer.setWorkingStatusIndicator(status("working"));
  assert.ok(shown()[1]!.startsWith(" │ * hello world"));
  assert.ok(!shown()[0]!.includes("working"));
  composer.setWorkingStatusIndicator(status("retry"));
  assert.ok(shown()[0]!.startsWith(" ╭─ * retry text ─"));
  assert.ok(shown()[1]!.startsWith(" │ › hello world"));
  composer.setWorkingStatusIndicator(undefined);

  // Never wider than the terminal, which would crash Pi.
  for (let width = 1; width < 20; width++)
    for (const line of composer.render(width))
      assert.ok(visibleWidth(line) <= width);

  // Bash mode switches border token.
  const tagged = fakeTheme("t");
  const bashComposer = new Composer(tui, editorTheme, keys, () => tagged);
  bashComposer.setText("!ls");
  assert.ok(bashComposer.render(40)[0]!.includes("<t:bashMode>"));
});

test("attachApp tracks live theme switches, flushes pending config save, and restores UI hooks on close", () => {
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
      getThinkingLevel: () => "off",
    } as unknown as ExtensionAPI;

    attachApp(pi, { configPath });

    let currentTheme = fakeTheme("v1");
    let editorFactory:
      | ((tui: TUI, theme: EditorTheme, keys: KeybindingsManager) => Composer)
      | undefined;
    const restored: string[] = [];

    const session = {
      mode: "tui",
      cwd: "/work/app",
      model: { name: "test-model", reasoning: false },
      ui: {
        get theme() {
          return currentTheme;
        },
        setHeader: (fn: unknown) => {
          if (fn === undefined) restored.push("header");
        },
        setEditorComponent: (fn: unknown) => {
          if (fn === undefined) restored.push("editor");
          else editorFactory = fn as typeof editorFactory;
        },
      },
    } as unknown as ExtensionContext;

    const fakeTui = {
      requestRender() {},
      terminal: { columns: 120, rows: 40 },
    } as unknown as TUI;

    handlers.get("session_start")?.({}, session);
    const composer = editorFactory!(
      fakeTui,
      {} as EditorTheme,
      {} as KeybindingsManager
    );

    // Live theme switch immediately reflected in the composer.
    assert.ok(composer.render(80)[0]!.includes("<v1:"));
    currentTheme = fakeTheme("v2");
    assert.ok(composer.render(80)[0]!.includes("<v2:"));

    // Shortcut queues debounced config save; shutdown flushes it immediately and restores UI hooks.
    shortcuts.get("ctrl+shift+v")?.();
    handlers.get("session_shutdown")?.({}, session);

    assert.deepEqual(restored.sort(), ["editor", "header"]);
    const persisted = JSON.parse(readFileSync(configPath, "utf8")) as {
      mode: string;
    };
    assert.equal(persisted.mode, TranscriptMode.Medium);

    // Rendering after close falls back to lastTheme without crashing.
    assert.ok(composer.render(80)[0]!.includes("<v2:"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
