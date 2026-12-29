import {
  type ExtensionAPI,
  type ExtensionContext,
  type Theme,
  type ThemeBg,
  type ThemeColor,
  type ToolRendererResolver,
} from "@earendil-works/pi-coding-agent";
import {
  Text,
  type TuiMouseEvent,
  stripTerminalSequences,
  visibleWidth,
} from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { attachApp } from "../src/app/lifecycle.ts";
import { TranscriptMode } from "../src/core/config.ts";
import {
  clean,
  cleanLine,
  duration,
  plural,
  shortPath,
} from "../src/core/format.ts";
import { MouseButton, MouseEventType } from "../src/kit/index.ts";
import {
  callTarget,
  linesChanged,
  summarizeCalls,
  toolLabel,
  toolOutput,
  toolTarget,
} from "../src/transcript/describe.ts";
import {
  type Call,
  Groups,
  type ReportSource,
  type SessionMessage,
} from "../src/transcript/groups.ts";
import { createReportRenderer } from "../src/transcript/reports.ts";
import {
  type ToolRenderContext,
  ToolView,
  createToolRenderer,
} from "../src/transcript/tool-renderer.ts";

const textBlock = (value: string) => ({ type: "text" as const, text: value });
const thinkingBlock = (value: string) => ({
  type: "thinking" as const,
  thinking: value,
});
const toolBlock = (id: string, name: string, args = {}) => ({
  type: "toolCall" as const,
  id,
  name,
  arguments: args,
});
const assistant = (...content: unknown[]): SessionMessage =>
  ({ role: "assistant", content }) as unknown as SessionMessage;

function fakeTheme(): Theme {
  const fgCodes: Record<string, string> = {
    text: "\x1b[38;2;205;214;244m",
    muted: "\x1b[38;2;166;173;200m",
    dim: "\x1b[38;2;147;153;178m",
    accent: "\x1b[38;2;166;227;161m",
    success: "\x1b[38;2;166;227;161m",
    warning: "\x1b[38;2;249;226;175m",
    error: "\x1b[38;2;243;139;168m",
    toolTitle: "\x1b[38;2;137;180;250m",
    toolOutput: "\x1b[38;2;166;173;200m",
  };
  const bgCodes: Record<string, string> = {
    customMessageBg: "\x1b[48;2;24;24;37m",
    toolPendingBg: "\x1b[48;2;40;40;56m",
    toolSuccessBg: "\x1b[48;2;36;48;47m",
    toolErrorBg: "\x1b[48;2;51;35;47m",
  };
  return {
    fg: (color: ThemeColor, text: string) =>
      `${fgCodes[color] ?? "\x1b[37m"}${text}\x1b[39m`,
    bg: (color: ThemeBg, text: string) =>
      `${bgCodes[color] ?? "\x1b[40m"}${text}\x1b[49m`,
    getBgAnsi: (color: ThemeBg) => bgCodes[color] ?? "",
    bold: (text: string) => `\x1b[1m${text}\x1b[22m`,
    italic: (text: string) => `\x1b[3m${text}\x1b[23m`,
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
    width: 60,
    height: 10,
    shift: false,
    alt: false,
    ctrl: false,
    ...overrides,
  };
}

function makeCtx(
  toolCallId: string,
  overrides: Partial<ToolRenderContext> = {}
): ToolRenderContext {
  return {
    toolCallId,
    args: {},
    cwd: "/work",
    expanded: false,
    isPartial: false,
    isError: false,
    durationMs: undefined,
    outputPad: 1,
    lastComponent: undefined,
    invalidate: () => {},
    ...overrides,
  } as unknown as ToolRenderContext;
}

test("format and call summary helpers say what was done, with the rest counted", () => {
  assert.deepEqual([undefined, 20, 1800, 59_990, 3_720_000].map(duration), [
    "-",
    "<0.1s",
    "1.8s",
    "1m 0s",
    "1h 2m",
  ]);
  assert.equal(plural(1, "other"), "1 other");
  assert.equal(clean("\x1b[32mok\x1b[0m\t\r\nnext"), "ok   \nnext");
  assert.equal(cleanLine("\x1b[32mok\x1b[0m\nhi"), "ok hi");
  assert.equal(shortPath("/work/src/a.ts", "/work"), "src/a.ts");
  assert.equal(shortPath("/work", "/work"), ".");
  assert.equal(shortPath("/work/..env", "/work"), "..env");
  assert.equal(toolLabel("mcp__exa__search"), "exa search");
  assert.equal(
    toolTarget({ oldText: "foo", path: "/work/src/a.ts" }, "/work"),
    "src/a.ts"
  );
  assert.equal(
    toolTarget({ prompt: "long prompt", description: "Audit code" }, "/work"),
    "Audit code"
  );

  const mk = (name: string) => ({
    id: name,
    name,
    args: {},
    running: false,
    failed: false,
  });
  assert.equal(
    summarizeCalls([
      mk("memory"),
      mk("bash"),
      mk("bash"),
      mk("read"),
      mk("edit"),
    ]),
    "Updated memory · ran 2 commands · read 1 file · made 1 edit"
  );
  assert.equal(
    summarizeCalls([
      mk("memory"),
      mk("bash"),
      mk("read"),
      mk("edit"),
      mk("grep"),
      mk("find"),
    ]),
    "Updated memory · ran 1 command · read 1 file · made 1 edit · +2 others"
  );
});

test("Groups groups everything in low, splits around edit/write in medium, and ungroups all in full", () => {
  const groups = new Groups();
  groups.message(
    assistant(
      thinkingBlock("checking files"),
      toolBlock("a", "read"),
      thinkingBlock("preparing edit"),
      toolBlock("b", "edit"),
      thinkingBlock("verifying"),
      toolBlock("c", "bash")
    )
  );

  const a = groups.byId.get("a")!;
  const b = groups.byId.get("b")!;
  const c = groups.byId.get("c")!;

  // Low: all 3 calls + thoughts live in one group led by `a`.
  const lowA = groups.groupFor(a, TranscriptMode.Low)!;
  assert.equal(lowA.leader, a);
  assert.deepEqual(lowA.calls, [a, b, c]);
  assert.equal(groups.groupFor(c, TranscriptMode.Low)!.leader, a);

  // Medium: `edit` is ungrouped; `a` and `c` are separate groups; thought before `edit` is not attached to `a`.
  const medA = groups.groupFor(a, TranscriptMode.Medium)!;
  assert.deepEqual(medA.calls, [a]);
  assert.equal(medA.items.length, 2); // thought("checking files") + read
  assert.equal(groups.groupFor(b, TranscriptMode.Medium), undefined);
  const medC = groups.groupFor(c, TranscriptMode.Medium)!;
  assert.deepEqual(medC.calls, [c]);
  assert.equal(medC.items.length, 2); // thought("verifying") + bash

  // Full: nothing is grouped.
  assert.equal(groups.groupFor(a, TranscriptMode.Full), undefined);
  assert.equal(groups.groupFor(b, TranscriptMode.Full), undefined);
  assert.equal(groups.groupFor(c, TranscriptMode.Full), undefined);

  // Assistant text breaks the span; re-seeing an old call does not rewind `current`.
  groups.message(assistant(textBlock("Done")));
  groups.see("a", "read", {});
  groups.message(assistant(toolBlock("d", "read")));
  assert.notEqual(
    groups.groupFor(groups.byId.get("d")!, TranscriptMode.Low)!.leader,
    a
  );
});

test("low groups all with the thin box, medium leaves edit/write native, full renders everything native", () => {
  const theme = fakeTheme();
  const groups = new Groups();
  let mode: TranscriptMode = TranscriptMode.Low;
  let renders = 0;

  const resolver = createToolRenderer({
    groups,
    getMode: () => mode,
    onRender: () => renders++,
  });

  // Every tool (including subagents with custom renderers) is wrapped for grouping and delegates natively when ungrouped.
  const nativeAgent = {
    renderCall: () => new Text("NATIVE-AGENT-CALL", 0, 0),
    renderResult: () => new Text("NATIVE-AGENT-RESULT", 0, 0),
  };
  const nativeBash = {
    renderCall: () => new Text("NATIVE-BASH-CALL", 0, 0),
    renderResult: () => new Text("NATIVE-BASH-RESULT", 0, 0),
  };
  const nativeEdit = {
    renderCall: () => new Text("NATIVE-EDIT-CALL", 0, 0),
    renderResult: () => new Text("NATIVE-EDIT-RESULT", 0, 0),
  };

  const agent = resolver("Agent", () => nativeAgent)!;
  const bash = resolver("bash", () => nativeBash)!;
  const edit = resolver("edit", () => nativeEdit)!;

  groups.message(assistant(thinkingBlock("running tests")));
  const agentView = agent.renderCall!(
    { prompt: "details", description: "Audit code" },
    theme,
    makeCtx("c0")
  ) as ToolView;
  const bashView = bash.renderCall!(
    { command: "npm test" },
    theme,
    makeCtx("c1")
  ) as ToolView;
  const editView = edit.renderCall!(
    { path: "/work/src/a.ts" },
    theme,
    makeCtx("c2")
  ) as ToolView;

  agent.renderResult!(
    { content: [textBlock("done")], details: {} },
    { expanded: false, isPartial: false },
    theme,
    makeCtx("c0", { durationMs: 100 })
  );
  bash.renderResult!(
    { content: [textBlock("ok")], details: {} },
    { expanded: false, isPartial: false },
    theme,
    makeCtx("c1", { durationMs: 250 })
  );
  edit.renderResult!(
    { content: [textBlock("ok")], details: {} },
    { expanded: false, isPartial: false },
    theme,
    makeCtx("c2", { durationMs: 150 })
  );

  groups.message(
    assistant(
      toolBlock("c0", "Agent", { description: "Audit code" }),
      toolBlock("c1", "bash", { command: "npm test" }),
      toolBlock("c2", "edit", { path: "/work/src/a.ts" })
    )
  );

  // Low: one box covering Agent + bash + edit, with the total time on the right.
  const low = agentView.render(60);
  assert.equal(low.length, 3);
  for (const line of low) assert.equal(visibleWidth(line), 59);
  assert.equal(bashView.render(60).length, 0);
  assert.equal(editView.render(60).length, 0);
  assert.ok(!low[1]!.includes(theme.getBgAnsi("customMessageBg")));
  assert.match(
    stripTerminalSequences(low[1]!),
    /^ │ › Started 1 agent · ran 1 command · made 1 edit +0\.5s │$/
  );

  // Clicking summary toggles the calls under a divider (including think + Agent rows).
  agentView.handleMouse(mouse({ x: 3, y: 0 }));
  assert.equal(renders, 1);
  const opened = agentView.render(60).map(stripTerminalSequences);
  assert.equal(opened.length, 8); // 3 for the header, think + Agent + bash + edit, border
  assert.ok(
    opened[3]!.includes("think") && opened[3]!.includes("running tests")
  );
  assert.ok(opened[4]!.includes("Agent") && opened[4]!.includes("Audit code"));
  assert.ok(opened[5]!.includes("bash") && opened[5]!.includes("npm test"));
  assert.ok(opened[6]!.includes("edit") && opened[6]!.includes("src/a.ts"));

  // Medium: Agent + bash stay grouped together; edit renders Pi's native Box!
  mode = TranscriptMode.Medium;
  groups.resetOpen(); // As the app does.
  const medHead = agentView.render(60).map(stripTerminalSequences);
  assert.equal(medHead.length, 3);
  assert.ok(medHead[1]!.includes("Started 1 agent · ran 1 command"));
  assert.equal(bashView.render(60).length, 0);
  const medEditRaw = editView.render(60);
  const medEditPlain = medEditRaw.map(stripTerminalSequences).join("\n");
  assert.ok(medEditPlain.includes("NATIVE-EDIT-CALL"));
  assert.ok(medEditPlain.includes("NATIVE-EDIT-RESULT"));
  assert.ok(
    medEditRaw.some((l) => l.includes(theme.getBgAnsi("toolSuccessBg")))
  );
  // Click on ungrouped tool returns undefined so Pi's MouseRegion toggles native expand.
  assert.equal(editView.handleMouse(mouse({ x: 3, y: 0 })), undefined);

  // Full: nothing grouped — Agent, bash, and edit all render their native UI!
  mode = TranscriptMode.Full;
  const fullAgent = agentView.render(60).map(stripTerminalSequences).join("\n");
  assert.ok(fullAgent.includes("NATIVE-AGENT-CALL"));
  assert.ok(fullAgent.includes("NATIVE-AGENT-RESULT"));
  const fullBash = bashView.render(60).map(stripTerminalSequences).join("\n");
  assert.ok(fullBash.includes("NATIVE-BASH-CALL"));
  assert.ok(fullBash.includes("NATIVE-BASH-RESULT"));
  const fullEdit = editView.render(60).map(stripTerminalSequences).join("\n");
  assert.ok(fullEdit.includes("NATIVE-EDIT-CALL"));
  assert.ok(fullEdit.includes("NATIVE-EDIT-RESULT"));
});

test("a call drawn before its message ends is grouped as it would be after a resume", () => {
  const first = assistant(textBlock("Let me look."), toolBlock("a", "read"));
  const second = assistant(toolBlock("b", "bash"));
  const groupOfB = (groups: Groups) =>
    groups
      .groupFor(groups.byId.get("b")!, TranscriptMode.Low)!
      .calls.map((call) => call.id);

  const live = new Groups();
  live.see("a", "read", {});
  live.message(first);
  live.see("b", "bash", {});
  live.message(second);

  const resumed = new Groups();
  resumed.message(first);
  resumed.message(second);

  assert.deepEqual(groupOfB(resumed), ["a", "b"]);
  assert.deepEqual(groupOfB(live), groupOfB(resumed));
});

test("text announced late does not split the calls of one message", () => {
  const groups = new Groups();
  groups.see("a", "bash", {}); // Pi draws ahead of its events...
  groups.textDrawn(); // ...so the text before `a` is announced after it.
  groups.see("b", "bash", {});
  groups.message(
    assistant(
      textBlock("Checking."),
      toolBlock("a", "bash"),
      toolBlock("b", "bash")
    )
  );
  groups.see("c", "bash", {});
  groups.message(assistant(toolBlock("c", "bash")));

  for (const id of ["a", "b", "c"]) {
    const { calls } = groups.groupFor(
      groups.byId.get(id)!,
      TranscriptMode.Low
    )!;
    assert.deepEqual(
      calls.map((call) => call.id),
      ["a", "b", "c"]
    );
  }
});

test("calls after a compaction in the middle of a run stay visible", () => {
  const theme = fakeTheme();
  let resolver: ToolRendererResolver | undefined;
  const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
  const pi = new Proxy(
    {
      on: (event: string, fn: (event: unknown, ctx: unknown) => void) =>
        handlers.set(event, fn),
      registerToolRenderer: (fn: ToolRendererResolver) => (resolver = fn),
      getThinkingLevel: () => "off",
      events: { on: () => () => {}, emit: () => {} },
      getMcpServers: () => [],
      getPendingNamespaces: () => [],
      getAllTools: () => [],
    },
    { get: (known, key) => Reflect.get(known, key) ?? (() => {}) }
  ) as unknown as ExtensionAPI;
  attachApp(pi, { configPath: join(tmpdir(), "pi-sano-unused.json") });

  const draw = (id: string) =>
    resolver!("bash", () => undefined)!.renderCall!(
      { command: id },
      theme,
      makeCtx(id)
    );
  const kept = {
    type: "message",
    message: assistant(toolBlock("kept", "bash")),
  };
  const ui = new Proxy(
    {
      theme,
      setFooter: (make: unknown) => {
        // Pi redraws the old chat, with a call that is no longer in the session.
        const tui = { requestRender() {}, invalidate: () => draw("old") };
        const data = { onBranchChange: () => () => {} };
        if (typeof make === "function") make(tui, theme, data);
      },
    },
    { get: (known, key) => Reflect.get(known, key) ?? (() => {}) }
  );
  const session = {
    mode: "tui",
    ui,
    cwd: "/",
    isProjectTrusted: () => false,
    isIdle: () => true,
    sessionManager: {
      buildContextEntries: () => [kept],
      getBranch: () => [],
    },
  } as unknown as ExtensionContext;

  handlers.get("session_start")!({}, session);
  handlers.get("agent_start")!({}, session);
  handlers.get("session_compact")!({}, session);
  handlers.get("message_end")!(
    { message: assistant(toolBlock("next", "bash")) },
    session
  );

  const line = (id: string) =>
    draw(id).render(60).map(stripTerminalSequences).join("\n");
  assert.match(line("next"), /bash next/);
  assert.match(line("kept"), /bash kept/);
});

test("clicking one card leaves other groups open, Ctrl+O resets them all", () => {
  const theme = fakeTheme();
  const groups = new Groups();
  const resolver = createToolRenderer({
    groups,
    getMode: () => TranscriptMode.Medium,
    onRender: () => {},
  });
  const draw = (id: string, name: string, expanded: boolean, last?: ToolView) =>
    resolver(name, () => undefined)!.renderCall!(
      { command: id },
      theme,
      makeCtx(id, { expanded, lastComponent: last })
    ) as ToolView;

  const bash = draw("a", "bash", false);
  const edit = draw("b", "edit", false);
  bash.render(60);
  bash.handleMouse(mouse({ y: 0 }));
  assert.equal(bash.render(60).length, 5);

  draw("b", "edit", true, edit); // Pi expands only the card that was clicked.
  assert.equal(bash.render(60).length, 5);

  draw("a", "bash", true, bash); // Ctrl+O opens everything...
  assert.equal(bash.render(60).length, 5);
  draw("a", "bash", false, bash); // ...and closes everything.
  assert.equal(bash.render(60).length, 3);
});

test("a folded group names what failed", () => {
  const theme = fakeTheme();
  const groups = new Groups();
  const resolver = createToolRenderer({
    groups,
    getMode: () => TranscriptMode.Low,
    onRender: () => {},
  });
  const run = (id: string, command: string, isError: boolean) => {
    const bash = resolver("bash", () => undefined)!;
    const view = bash.renderCall!({ command }, theme, makeCtx(id));
    bash.renderResult!(
      { content: [], details: {} },
      { expanded: false, isPartial: false },
      theme,
      makeCtx(id, { isError })
    );
    return view;
  };
  const view = run("a", "cd /work && npm test", true);
  const line = (width: number) =>
    stripTerminalSequences(view.render(width)[1]!)
      .replace(/ {3,}/g, " ~ ")
      .trim();
  assert.equal(line(60), "│ › bash npm test ~ 1 failed │");
  run("b", "ls", false);
  assert.equal(line(60), "│ › Ran 2 commands ~ 1 failed: npm test │");
  run("c", "false", true);
  assert.equal(line(60), "│ › Ran 3 commands ~ 2 failed: npm test, false │");
  assert.equal(line(40), "│ › Ran 3 comm...  2 failed: npm ... │");
});

test("work reported by another plugin joins the group around it", () => {
  const theme = fakeTheme();
  const source: ReportSource = {
    customType: "job-ended",
    read: (details) =>
      Array.isArray(details)
        ? details.map((target: string) => ({
            id: target,
            name: "finished",
            target,
            text: "9 files",
            failed: target === "Task two",
            ms: 19_000,
            did: (count) => `${plural(count, "job")} finished`,
          }))
        : undefined,
  };
  const reportOf = (details: unknown) =>
    ({
      role: "custom",
      customType: "job-ended",
      content: "",
      display: true,
      details,
    }) as unknown as SessionMessage;
  const bash = (id: string) =>
    assistant(toolBlock(id, "bash", { command: "ls" }));

  for (const mode of [
    TranscriptMode.Low,
    TranscriptMode.Medium,
    TranscriptMode.Full,
  ]) {
    const groups = new Groups([source]);
    const deps = { groups, getMode: () => mode, onRender: () => {} };
    const draw = (message: SessionMessage) =>
      createReportRenderer(deps, () => "/work")(
        message as never,
        { expanded: false, outputPad: 1 } as never,
        theme
      );
    // Drawn first, then recorded: it must not be counted twice.
    const message = reportOf(["Task one", "Task two"]);
    const view = draw(message)!;
    groups.message(message);
    groups.message(bash("next"));
    groups.message({
      role: "toolResult",
      toolCallId: "next",
      content: [],
      durationMs: 1000,
    } as unknown as SessionMessage);
    const lines = view.render(80).map(stripTerminalSequences);

    if (mode === TranscriptMode.Full) {
      assert.ok(lines.join().includes("Finished: Task one"));
      assert.ok(lines.join().includes("Finished: Task two"));
      continue;
    }
    assert.equal(lines.length, 3);
    assert.match(
      lines[1]!,
      /2 jobs finished · ran 1 command +1 failed: Task two {2}39s/
    );
    view.handleMouse!(mouse({ y: 1 }));
    const open = view.render(80).map(stripTerminalSequences);
    assert.match(open[3]!, /finished {2}Task one +19s/);
    assert.match(open[4]!, /finished {2}Task two {2}9 files +19s/);
    assert.match(open[5]!, /bash {6}ls +1\.0s/);

    // A message it cannot read is left to Pi, and ends the group like any other text.
    const unreadable = reportOf({ changed: true });
    assert.equal(draw(unreadable), undefined);
    groups.message(unreadable);
    groups.message(bash("after"));
    const after = groups.groupFor(groups.byId.get("after")!, mode)!;
    assert.deepEqual(
      after.calls.map(({ id }) => id),
      ["after"]
    );
  }
});

const done = (call: Partial<Call>): Call => ({
  id: "1",
  name: "read",
  args: {},
  running: false,
  failed: false,
  ...call,
});

test("memory, scripts, images and searches say what they were about", () => {
  const memory = (args: Record<string, unknown>) =>
    done({ name: "memory", args });
  const search = memory({ action: "search", query: "exa", period: "2026-12" });
  const write = memory({
    action: "update",
    type: "project",
    projectName: "orbit",
    content: "# Long",
  });
  const older = memory({ action: "write", target: "daily" });
  assert.equal(callTarget(search, "/"), "search exa in 2026-12");
  assert.equal(callTarget(write, "/"), "update project orbit");
  assert.equal(callTarget(older, "/"), "write daily");

  const inner = (name: string) => ({ name, args: "{}", status: "ok" });
  const script = done({
    name: "codemode",
    args: { code: "// look\nreturn 1" },
    result: {
      content: [
        textBlock(
          "Script failed\nWall time 0.1 seconds\nOutput:\nScript error:\nno file"
        ),
      ],
      details: { calls: ["read", "read", "mcp__exa__search"].map(inner) },
    },
  });
  assert.equal(callTarget(script, "/"), "read ×2, exa search");
  assert.equal(toolOutput(script), "Script error:\nno file");
  assert.equal(callTarget({ ...script, result: undefined }, "/"), "return 1");

  const image = done({
    result: {
      content: [{ type: "image", data: "AA==", mimeType: "image/png" }],
      details: undefined,
    },
  });
  assert.equal(
    summarizeCalls([search, search, write, image, script]),
    "Searched memory 2 times · updated memory · viewed 1 image · ran 1 script"
  );
  const grep = done({ name: "grep", args: { pattern: "foo", path: "/w/src" } });
  assert.equal(callTarget(grep, "/w"), "foo in src");
  const edit = done({
    name: "edit",
    result: {
      content: [],
      details: { diff: "  9 same\n-10 old\n+10 new\n+11 - more\n    ..." },
    },
  });
  assert.deepEqual(linesChanged(edit), { added: 2, removed: 1 });
});

test("a call knows the prompt it came from, and an open row can be clicked", () => {
  const groups = new Groups();
  const ask = (text: string) =>
    groups.message({
      role: "user",
      content: text,
    } as unknown as SessionMessage);
  ask('<skill name="pdf" location="/x">\nlong\n</skill>\n\nMake it\nquickly');
  groups.message(
    assistant(
      thinkingBlock("why"),
      toolBlock("a", "read", { path: "a.ts" }),
      toolBlock("b", "read", { path: "b.ts" })
    )
  );
  ask("Make it");
  groups.message(assistant(toolBlock("c", "read")));
  const prompts = ["a", "b", "c"].map((id) => groups.byId.get(id)!.prompt!);
  assert.deepEqual(
    prompts.map(({ text }) => text),
    ["Make it", "Make it", "Make it"]
  );
  assert.equal(prompts[0], prompts[1]);
  assert.notEqual(prompts[1], prompts[2]);

  const opened: string[] = [];
  const call = groups.byId.get("a")!;
  const view = new ToolView(
    {
      groups,
      getMode: () => TranscriptMode.Low,
      onRender: () => {},
      onOpenCall: ({ id }) => opened.push(id),
      onOpenThought: (thought) => opened.push(thought),
    },
    undefined,
    call,
    fakeTheme(),
    { cwd: "/", expanded: false, outputPad: 1 } as ToolRenderContext
  );
  view.render(60);
  view.handleMouse(mouse({ y: 1 }));
  view.render(60);
  for (const y of [3, 4, 5]) view.handleMouse(mouse({ y }));
  assert.deepEqual(opened, ["why", "a", "b"]);
  // The lower border is part of the box, so it closes it like the summary does.
  assert.deepEqual(view.handleMouse(mouse({ y: 6 })), { handled: true });
  assert.equal(view.render(60).length, 3);
});
