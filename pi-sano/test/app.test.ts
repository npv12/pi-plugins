import type {
  ExtensionAPI,
  ExtensionContext,
  KeybindingsManager,
  ReadonlyFooterDataProvider,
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

import { COMPOSER_SIDE, Composer } from "../src/app/composer.ts";
import { Footer } from "../src/app/footer.ts";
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

test("Footer reads branch from footerData, cleans up listener on dispose, drops items when narrow, and handles mode/sidebar clicks", () => {
  const theme = fakeAnsiTheme();
  let branch: string | null = "main";
  let branchListener: (() => void) | undefined;
  let unsubscribed = false;
  let branchRenders = 0;
  let cycled = 0;
  let toggled = 0;
  let awake: boolean | undefined;
  let sidebarVisible = false;

  const footerData: ReadonlyFooterDataProvider = {
    getGitBranch: () => branch,
    getExtensionStatuses: () => new Map(),
    getAvailableProviderCount: () => 1,
    onBranchChange: (cb) => {
      branchListener = cb;
      return () => {
        unsubscribed = true;
      };
    },
  };

  const footer = new Footer({
    getTheme: () => theme,
    footerData,
    onBranchChange: () => branchRenders++,
    onCycleMode: () => cycled++,
    onToggleAwake: () => (awake = !awake),
    onToggleSidebar: () => toggled++,
    getState: () => ({
      cwd: "/work/my-project",
      modelName: "claude-sonnet",
      reasoning: true,
      thinkingLevel: "high",
      mode: TranscriptMode.Low,
      awake,
      sidebarVisible,
      changedFiles: 3,
    }),
  });

  const wide = footer.render(80);
  assert.equal(wide.length, 1);
  assert.equal(visibleWidth(wide[0]!), 80);
  const plainWide = stripTerminalSequences(wide[0]!);
  assert.ok(plainWide.includes("main"));
  assert.ok(plainWide.includes("+3"));
  assert.ok(plainWide.includes("my-project"));
  assert.ok(plainWide.includes("claude-sonnet"));
  assert.ok(plainWide.includes("high"));
  assert.ok(plainWide.includes("low"));

  // Model stays visible even when the sidebar is open.
  sidebarVisible = true;
  assert.ok(
    stripTerminalSequences(footer.render(80)[0]!).includes("claude-sonnet")
  );
  sidebarVisible = false;

  // Narrow width drops folder/model before branch and mode.
  const narrow = footer.render(30);
  assert.equal(visibleWidth(narrow[0]!), 30);
  const plainNarrow = stripTerminalSequences(narrow[0]!);
  assert.ok(plainNarrow.includes("main"));
  assert.ok(!plainNarrow.includes("my-project"));
  assert.ok(plainNarrow.includes("low"));

  // Branch change event triggers callback; dispose unsubscribes.
  branch = "feat/ui";
  branchListener?.();
  assert.equal(branchRenders, 1);
  footer.dispose();
  assert.equal(unsubscribed, true);

  // Re-render at 80 cols so click coordinates match.
  const line = stripTerminalSequences(footer.render(80)[0]!);
  assert.equal(footer.handleMouse(mouse({ x: 5, width: 80 })), undefined);
  const modeX = line.indexOf("low");
  footer.handleMouse(mouse({ x: modeX, width: 80 }));
  assert.equal(cycled, 1);
  footer.handleMouse(mouse({ x: 80 - COMPOSER_SIDE - 1, width: 80 }));
  assert.equal(toggled, 1);

  // The cup is only there when the computer can be kept awake.
  const cup = "\uF0F4";
  assert.ok(!line.includes(cup));
  awake = false;
  const cupX = stripTerminalSequences(footer.render(80)[0]!).indexOf(cup);
  footer.handleMouse(mouse({ x: cupX, width: 80 }));
  assert.equal(awake, true);
  assert.ok(footer.render(80)[0]!.includes(theme.fg("accent", cup)));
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
      events: { on: () => () => {}, emit: () => {} },
      getMcpServers: () => [],
      getPendingNamespaces: () => [],
      getAllTools: () => [],
      registerCommand: () => {},
      registerToolRenderer: () => {},
      registerMarkdownTransformer: () => {},
      getSettings: () => ({ hideThinkingBlock: false }),
      getThinkingLevel: () => "off",
    } as unknown as ExtensionAPI;

    attachApp(pi, { configPath });

    let currentTheme = fakeTheme("v1");
    let footerFactory:
      | ((tui: TUI, theme: Theme, data: ReadonlyFooterDataProvider) => Footer)
      | undefined;
    const restored: string[] = [];

    const session = {
      mode: "tui",
      cwd: "/work/app",
      model: { name: "test-model", reasoning: false },
      sessionManager: { buildContextEntries: () => [], getBranch: () => [] },
      isProjectTrusted: () => false,
      ui: {
        get theme() {
          return currentTheme;
        },
        notify: () => {},
        setHeader: (fn: unknown) => {
          if (fn === undefined) restored.push("header");
        },
        setFooter: (fn: unknown) => {
          if (fn === undefined) restored.push("footer");
          else footerFactory = fn as typeof footerFactory;
        },
        setEditorComponent: (fn: unknown) => {
          if (fn === undefined) restored.push("editor");
        },
        setHiddenThinkingLabel: (label: unknown) => {
          if (label === undefined) restored.push("thinking");
        },
      },
    } as unknown as ExtensionContext;

    let renders = 0;
    const fakeTui = {
      invalidate() {},
      requestRender: () => renders++,
      terminal: { columns: 120, rows: 40 },
    } as unknown as TUI;
    const footerData: ReadonlyFooterDataProvider = {
      getGitBranch: () => "main",
      getExtensionStatuses: () => new Map(),
      getAvailableProviderCount: () => 1,
      onBranchChange: () => () => {},
    };

    handlers.get("session_start")?.({}, session);
    const footer = footerFactory!(fakeTui, currentTheme, footerData);

    // Live theme switch immediately reflected in Footer output.
    assert.ok(footer.render(80)[0]!.includes("<v1:"));
    currentTheme = fakeTheme("v2");
    assert.ok(footer.render(80)[0]!.includes("<v2:"));

    // Model select triggers render.
    const before = renders;
    handlers.get("model_select")?.({}, session);
    assert.equal(renders, before + 1);

    // Shortcut queues debounced config save; shutdown flushes it immediately and restores UI hooks.
    shortcuts.get("ctrl+shift+v")?.();
    handlers.get("session_shutdown")?.({}, session);

    assert.deepEqual(restored.sort(), [
      "editor",
      "footer",
      "header",
      "thinking",
    ]);
    const persisted = JSON.parse(readFileSync(configPath, "utf8")) as {
      mode: string;
    };
    assert.equal(persisted.mode, TranscriptMode.Medium);

    // Rendering after close falls back to lastTheme without crashing.
    assert.ok(footer.render(80)[0]!.includes("<v2:"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("your messages are quoted on screen, which draws the bar beside every line", () => {
  let draw: ((text: string) => string) | undefined;
  let types: unknown;
  const pi = new Proxy(
    {
      registerMarkdownTransformer: (
        fn: (text: string) => string,
        options: { messageTypes: string[] }
      ) => {
        draw = fn;
        types = options.messageTypes;
      },
    },
    { get: (known, key) => Reflect.get(known, key) ?? (() => {}) }
  ) as unknown as ExtensionAPI;
  attachApp(pi, { configPath: join(tmpdir(), "pi-sano-unused.json") });
  assert.equal(draw!("one\n\ntwo"), "> one\n> \n> two");
  assert.deepEqual(types, ["user"]);
});
