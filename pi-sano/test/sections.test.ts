import assert from "node:assert/strict";
import test from "node:test";

import type { Context, Part } from "../../pi-context/src/api.ts";
import type { Git } from "../../pi-git/src/api.ts";
import type { Links } from "../../pi-links/src/api.ts";
import type { Quota } from "../../pi-quota/src/api.ts";
import type { Recap } from "../../pi-recap/src/api.ts";
import { openApp } from "./fake-app.ts";

const settle = () => new Promise((resolve) => setImmediate(resolve));

const context: Context = {
  usage: {
    input: 10,
    output: 5,
    cacheRead: 80,
    cacheWrite: 10,
    cost: 1.234,
    cacheRate: 0.8,
    rate: 52.14,
  },
  compactions: 1,
  instructions: ["AGENTS.md"],
  skills: ["design"],
};

test("without other plugins, their sections are hidden", async () => {
  const app = openApp();
  await settle();
  const text = app.shown().join("\n");
  assert.match(text, /Context/);
  assert.doesNotMatch(text, /Quota|Subagents|Cache hit|Speed|Cost|Details/);
  app.close();
});

test("context shows its size and cache, opens into its text, and compacts after a run", async () => {
  const parts: Part[] = [
    {
      kind: "results",
      tokens: 900,
      pieces: [
        {
          name: "read",
          call: { name: "read", args: { path: "/work/a.ts" } },
          text: "the code",
          tokens: 900,
        },
      ],
    },
  ];
  const app = openApp({
    session: {
      getContextUsage: () => ({
        tokens: 50_000,
        contextWindow: 200_000,
        percent: 25,
      }),
    },
    served: { "context:rpc:get": context, "context:rpc:parts": parts },
  });
  await settle();
  const text = app.shown().join("\n");
  assert.match(
    text,
    /Context +25%\n▰+\n {2}Tokens +50k of 200k\n {2}Cache hit +80\.0%\n {2}Speed +52\.1 tokens\/s\n {2}Cost +\$1\.23\n\n +Details +Compact\n\nModel/
  );

  app.click("Details");
  await settle();
  assert.match(app.dialog()!, /25% full/);
  assert.match(app.dialog()!, /■ Tool results +~900 +0\.\d%/);
  assert.match(app.dialog()!, /□ Free/);
  assert.match(app.dialog()!, /Compactions +1/);
  app.type("\r");
  assert.match(app.dialog()!, /1 item, largest first/);
  app.type("\r");
  assert.match(app.dialog()!, /read a\.ts[\s\S]*the code/);
  for (let count = 0; count < 3; count++) app.type("\x1b");
  assert.equal(app.dialog(), undefined);

  app.fire("agent_start");
  app.click("Compact");
  assert.match(app.shown().join("\n"), /Compact queued/);
  assert.deepEqual(app.did, []);
  app.fire("agent_settled");
  await settle();
  assert.deepEqual(app.did, [["compact"]]);
  app.fire("session_before_compact");
  assert.match(app.shown().join("\n"), /Compacting/);
  app.close();
});

test("quota shows the limit that runs out first, and checks again on a click", async () => {
  const provider = {
    checking: false,
    current: false,
    limits: [
      { id: "h", label: "5h", window: "5h", percentLeft: 90 },
      { id: "w", label: "Weekly", window: "7d", percentLeft: 40 },
    ],
    tightest: "w",
  };
  const quota: Quota = {
    providers: [
      { ...provider, id: "1", name: "OpenAI", account: "work", current: true },
      { ...provider, id: "2", name: "OpenAI", account: "home" },
      {
        ...provider,
        id: "3",
        name: "Zed",
        limits: [],
        tightest: undefined,
        problem: "Signed out",
      },
      { ...provider, id: "4", name: "Quiet", limits: [], tightest: undefined },
    ],
  };
  const app = openApp({
    served: { "quota:rpc:get": quota, "quota:rpc:refresh": quota },
  });
  await settle();
  const text = app.shown().join("\n");
  assert.match(
    text,
    /OpenAI work ● +7d +40%\n {2}OpenAI home +7d +40%\n {2}Zed +Signed out/
  );
  assert.doesNotMatch(text, /Quiet/);
  app.click("Quota");
  assert.deepEqual(app.requests.at(-1), ["quota:rpc:refresh", {}]);
  await settle();
  app.click("OpenAI work");
  assert.match(app.dialog()!, /OpenAI work ● in use/);
  assert.match(app.dialog()!, /Weekly +▰+ +40% left/);
  app.close();
});

test("subagents are listed by whether they still work", async () => {
  const run = (id: number, status: string) => ({
    id: String(id),
    type: "worker",
    description: `Task ${id}`,
    status,
    startedAt: id * 1000,
    completedAt: status === "completed" ? id * 1000 + 5000 : undefined,
    toolUses: 0,
  });
  const agents = [
    ...[1, 2, 3, 4, 5, 6].map((id) => run(id, "running")),
    run(7, "queued"),
    run(8, "completed"),
  ];
  const app = openApp({ served: { "subagents:rpc:list": { agents } } });
  await settle();
  const text = () => app.shown().join("\n");
  assert.match(text(), /Subagents\n\n +Active 7 +Inactive 1\n\n {2}◌ Task 6/);
  assert.match(text(), /View 2 more/);
  assert.doesNotMatch(text(), /Task 7/);
  app.click("View 2 more");
  assert.match(text(), /○ Task 7 +queued\n\n +View less/);
  app.click("Inactive");
  assert.match(text(), /✓ Task 8 +5\.0s/);
  assert.doesNotMatch(text(), /View|Task 1/);
  app.close();
});

test("shells are listed like subagents, and open with their output", async () => {
  const shell = (id: number, status: string) => ({
    id: String(id),
    command: `make ${id}\nmore`,
    status,
    startedAt: id * 1000,
    completedAt: status === "running" ? undefined : id * 1000 + 5000,
    output: `built ${id}`,
  });
  const app = openApp({
    served: {
      "shells:rpc:get": { shells: [shell(2, "running"), shell(1, "error")] },
      "shells:rpc:stop": {},
    },
  });
  await settle();
  const text = () => app.shown().join("\n");
  assert.match(text(), /Shells\n\n +Active 1 +Inactive 1\n\n {2}◌ make 2/);
  app.click("make 2");
  await settle();
  assert.match(app.dialog()!, /Stop[^]+running[^]+more[^]+built 2/);
  app.type("\x1b[B");
  app.type("\r");
  await settle();
  assert.deepEqual(app.requests.at(-1), ["shells:rpc:stop", { id: "2" }]);
  app.emit("shells:changed", { shells: [shell(2, "stopped")] });
  assert.doesNotMatch(app.dialog()!, /Stop\b/);
  assert.match(app.dialog()!, /stopped 5\.0s/);
  app.close();
});

const recap: Recap = {
  text: "It fixed the login.",
  writing: false,
  history: [{ text: "It fixed the login.", at: 0 }],
};
const user = (content: string) => ({ message: { role: "user", content } });
const calls = (...blocks: object[]) => ({
  message: { role: "assistant", content: blocks },
});
const call = (id: string, name: string, args: object) => ({
  type: "toolCall",
  id,
  name,
  arguments: args,
});
const result = (id: string, text: string, more = {}) => ({
  message: {
    role: "toolResult",
    toolCallId: id,
    content: [{ type: "text", text }],
    ...more,
  },
});

test("activity lists what was done for each prompt, and searches it", async () => {
  const app = openApp({
    served: { "recap:rpc:get": recap, "recap:rpc:generate": recap },
  });
  app.press("ctrl+shift+a");
  await settle();
  const text = () => app.shown().join("\n");
  assert.match(
    text(),
    /Recap +›\n {2}It fixed the login\.\n\nWhat the agent does/
  );

  for (const event of [
    user("Fix the login"),
    calls(call("a", "read", { path: "/work/src/login.ts" })),
    result("a", "code"),
    calls(call("b", "edit", { path: "/work/src/login.ts" })),
    result("b", "", { details: { diff: "-1 old\n+1 new\n+2 more" } }),
    user("Test it"),
    calls(call("c", "bash", { command: "cd /work && npm test" })),
    result("c", "ok\n  Timeout in AUTH", { isError: true }),
  ]) {
    app.fire("message_end", event);
  }
  await settle();
  assert.match(
    text(),
    /Test it\n {2}Ran 1 command · 1 failed\n\nFix the login +\+2 -1\n {2}Read 1 file · made 1 edit/
  );
  app.click("Read 1 file");
  assert.match(text(), /edit {2}src\/login\.ts\n {2}read {2}src\/login\.ts/);

  // Typing searches, also in what came back.
  for (const key of "auth") app.type(key);
  assert.match(text(), /auth +1 found/);
  assert.match(text(), /bash {2}npm test\n +Timeout in AUTH/);
  assert.doesNotMatch(text(), /Fix the login/);
  app.type("\r");
  assert.match(
    app.dialog()!,
    /bash npm test[\s\S]*Failed[\s\S]*Timeout in AUTH/
  );
  app.type("\x1b");
  await settle();
  app.type("\x1b"); // Empties the search.
  assert.match(text(), /Fix the login/);
  app.type("\x1b");
  assert.equal(app.getFocused(), app.editor);

  app.click("Recap");
  assert.deepEqual(app.requests.at(-1), ["recap:rpc:generate", {}]);
  app.close();
});

test("resources open what they name", async () => {
  const git: Git = {
    repository: {
      branch: "main",
      github: "me/app",
      files: [
        { path: "src/a.ts", state: "modified", added: 3, removed: 1 },
        ...["b", "c", "d", "e", "f"].map((name) => ({
          path: `${name}.ts`,
          state: "new" as const,
        })),
      ],
    },
  };
  const links: Links = {
    links: [
      {
        service: "github",
        url: "https://github.com/me/app/pull/12",
        label: "app #12",
        title: "Fix it",
        state: "done",
      },
      {
        service: "linear",
        url: "https://linear.app/t/issue/ENG-7",
        label: "ENG-7",
      },
    ],
  };
  const app = openApp({
    served: {
      "git:rpc:get": git,
      "git:rpc:diff": "@@ -1 +1 @@\n-old\n+new",
      "links:rpc:get": links,
      "context:rpc:get": context,
      "context:rpc:instruction": "Be kind.",
    },
  });
  app.press("ctrl+shift+a");
  app.type("\t");
  await settle();
  const text = () => app.shown().join("\n");
  assert.match(text(), /✓ #12 Fix it\n {2}\S+ ENG-7/);
  assert.match(text(), /Skills +1\n {2}design\n/);
  assert.doesNotMatch(text(), /Changes|Instructions|Plugins/);

  app.click("More details");
  assert.match(
    app.dialog()!,
    /Changes +6[\s\S]* src\/a\.ts +\+3 -1[\s\S]* f\.ts +new[\s\S]*Instructions +1[\s\S]*Plugins/
  );
  app.type("\r");
  await settle();
  assert.match(app.dialog()!, /src\/a\.ts[\s\S]*-old[\s\S]*\+new/);
  app.type("\x1b"); // Back to the list.
  assert.match(app.dialog()!, /Changes +6/);
  for (let step = 0; step < 6; step++) app.type("\x1b[B"); // Past the files.
  app.type("\r");
  await settle();
  assert.match(app.dialog()!, /AGENTS\.md[\s\S]*Be kind\./);
  app.type("\x1b");
  app.dialog();
  app.type("\x1b");
  await settle();
  app.click("#12");
  app.click("design");
  await settle();
  assert.deepEqual(app.did, [
    [
      process.platform === "darwin" ? "open" : "xdg-open",
      "https://github.com/me/app/pull/12",
    ],
    ["paste", "/skill:design "],
  ]);
  assert.equal(app.getFocused(), app.editor);
  assert.match(app.footer(), /\+6/);
  app.close();
});
