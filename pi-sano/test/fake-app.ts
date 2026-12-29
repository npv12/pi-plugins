/** pi-sano running in a made-up Pi. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  type Container,
  type ScrollView,
  type TUI,
  stripTerminalSequences,
} from "@earendil-works/pi-tui";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { attachApp } from "../src/app/lifecycle.ts";
import type { Config } from "../src/core/config.ts";
import { subagentReports } from "../src/integrations/pi-subagents/reports.ts";
import { Fg, type TabGroup } from "../src/kit/index.ts";
import { shellReports } from "../src/transcript/shell-reports.ts";
import { fakeTheme, mouse } from "./helpers.ts";

export function fakeViewportTui(chat: Component, columns = 140) {
  let layoutRoot: Component | undefined = chat;
  let focused: Component | undefined;

  const tui = {
    [Symbol.for("@earendil-works/pi-tui/viewport")]: true,
    terminal: { columns, rows: 30 },
    get layoutRoot() {
      return layoutRoot;
    },
    setLayoutRoot(next: Component | undefined) {
      layoutRoot = next;
    },
    setFocus(next: Component) {
      if (focused && "focused" in focused) focused.focused = false;
      focused = next;
      if ("focused" in next) next.focused = true;
    },
    requestRender() {},
    invalidate() {},
  };
  return {
    tui: tui as unknown as TUI & { setLayoutRoot(next?: Component): void },
    getLayoutRoot: () => layoutRoot,
    getFocused: () => focused,
  };
}

interface Options {
  columns?: number;
  /** Added to the session. */
  session?: object;
  /** What other plugins answer, by channel: "git:rpc:get". */
  served?: Record<string, unknown>;
}

/** pi-sano in a session, with the footer's sidebar icon to look at and click. */
export function openApp({
  columns = 140,
  session: more = {},
  served = {},
}: Options = {}) {
  const chat: Component = { render: () => ["chat"], invalidate() {} };
  const fake = fakeViewportTui(chat, columns);
  const dir = mkdtempSync(join(tmpdir(), "pi-sano-sidebar-"));
  const configPath = join(dir, "pi-sano.json");
  const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
  const shortcuts = new Map<string, () => void>();
  const rest = {
    get: (known: object, key: string | symbol) =>
      Reflect.get(known, key) ?? (() => {}),
  };
  const events = new EventEmitter();
  const bus = {
    emit: (channel: string, data: unknown) => void events.emit(channel, data),
    on: (channel: string, handler: (data: unknown) => void) => {
      events.on(channel, handler);
      return () => void events.off(channel, handler);
    },
  };
  const requests: Array<[channel: string, request: object]> = [];
  for (const [channel, data] of Object.entries(served)) {
    bus.on(channel, (raw) => {
      const { requestId, ...request } = raw as { requestId: string };
      requests.push([channel, request]);
      bus.emit(`${channel}:reply:${requestId}`, { success: true, data });
    });
  }
  const did: unknown[][] = [];
  const pi = new Proxy(
    {
      events: bus,
      getMcpServers: () => [],
      getPendingNamespaces: () => [],
      getAllTools: () => [],
      exec: async (command: string, args: string[]) => {
        did.push([command, ...args]);
        return { code: 0, stdout: "", stderr: "" };
      },
      setModel: async ({ id }: { id: string }) => {
        did.push(["model", id]);
        return true;
      },
      setThinkingLevel: (level: string) => did.push(["thinking", level]),
      on: (event: string, fn: (event: unknown, ctx: unknown) => void) =>
        handlers.set(event, fn),
      registerShortcut: (key: string, { handler }: { handler: () => void }) =>
        shortcuts.set(key, handler),
      getThinkingLevel: () => "off",
    },
    rest
  ) as unknown as ExtensionAPI;

  let footer!: Component;
  const dialogs: Component[] = [];
  const keys = {
    matches: (data: string, action: string) =>
      action === "app.interrupt" && data === "\x1b",
  };
  let editor: Component | undefined;
  const theme = fakeTheme();
  const ui = new Proxy(
    {
      theme,
      pasteToEditor: (text: string) => did.push(["paste", text]),
      custom: (make: (...args: unknown[]) => Component) =>
        new Promise((resolve) => {
          const before = fake.getFocused()!;
          dialogs.push(
            make(fake.tui, theme, keys, (value: unknown) => {
              dialogs.pop();
              fake.tui.setFocus(before);
              resolve(value);
            })
          );
          fake.tui.setFocus(dialogs.at(-1)!);
        }),
      setFooter: (make?: (...args: unknown[]) => Component) => {
        if (make)
          footer = make(fake.tui, theme, {
            onBranchChange: () => () => {},
            getGitBranch: () => "main",
          });
      },
      setEditorComponent: (make?: (...args: unknown[]) => Component) => {
        editor = make?.(fake.tui, {}, { matches: () => false });
        if (editor) fake.tui.setFocus(editor);
      },
    },
    rest
  );
  const session = {
    mode: "tui",
    cwd: "/work",
    ui,
    sessionManager: {
      buildContextEntries: () => [],
      getBranch: () => [],
      getSessionName: () => undefined,
    },
    modelRegistry: {
      getProviderDisplayName: (provider: string) => provider,
      getAvailable: () => [],
    },
    scopedModels: [],
    isIdle: () => true,
    isProjectTrusted: () => false,
    getContextUsage: () => undefined,
    compact: () => did.push(["compact"]),
    ...more,
  };

  attachApp(pi, { configPath, reports: [subagentReports, shellReports] });
  handlers.get("session_start")!({}, session);
  const tabs = () => {
    const root = fake.getLayoutRoot() as Container;
    const panel = root.children.at(-1) as Container;
    return panel.children[1] as unknown as TabGroup<string>;
  };
  /** The page of the active tab, as Pi would lay it out. */
  const page = () =>
    (tabs() as unknown as { activePage: { scroll: ScrollView } }).activePage
      .scroll;
  const draw = () => {
    const lines = page().render(39);
    page().updateLayout(lines.length, 26, () => {});
    return lines;
  };
  return {
    ...fake,
    chat,
    did,
    requests,
    emit: bus.emit,
    fire: (event: string, data: object = {}) =>
      handlers.get(event)!(data, session),
    tabs,
    /** The active tab, without colors or the space around it. */
    shown: () =>
      draw().map((line) => stripTerminalSequences(line).slice(2, 37).trimEnd()),
    /** Clicks the first line that has this text, on the text. */
    click: (text: string) => {
      const lines = draw().map(stripTerminalSequences);
      const y = lines.findIndex((line) => line.includes(text));
      if (y < 0) throw new Error(`No "${text}" in:\n${lines.join("\n")}`);
      const at = {
        x: lines[y]!.indexOf(text),
        y,
        width: 39,
        height: lines.length,
      };
      (page().children[0] as Component).handleMouse!(mouse(at));
    },
    footer: () => footer.render(100).map(stripTerminalSequences).join(),
    /** What the open popup shows. Undefined when there is none. */
    dialog: () =>
      dialogs.at(-1) &&
      dialogs.at(-1)!.render(100).map(stripTerminalSequences).join("\n"),
    clickDialog: (x: number, y: number) =>
      dialogs.at(-1)!.handleMouse!(mouse({ x, y, width: 100, height: 30 })),
    type: (data: string) => fake.getFocused()!.handleInput!(data),
    editor: editor!,
    press: (key: string) => shortcuts.get(key)!(),
    clickIcon: () => {
      footer.render(100);
      footer.handleMouse!(mouse({ x: 96, y: 0, width: 100 }));
    },
    sidebarShown: () =>
      footer.render(100)[0]!.includes(theme.fg(Fg.Accent, "\uEBF4")),
    /** Ends the session, and returns the settings it saved. */
    close: () => {
      handlers.get("session_shutdown")!({}, session);
      const saved = existsSync(configPath)
        ? readFileSync(configPath, "utf8")
        : "{}";
      rmSync(dir, { recursive: true });
      return JSON.parse(saved) as Config;
    },
  };
}
