/** What clicks and shortcuts do. */
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";

import type { Part } from "../../../pi-context/src/api.ts";
import type { GitFile } from "../../../pi-git/src/api.ts";
import { BtwScreen } from "../btw/screen.ts";
import { shortPath } from "../core/format.ts";
import { callPage } from "../dialogs/call.ts";
import { confirmQuit } from "../dialogs/confirm-quit.ts";
import { contextPage } from "../dialogs/context.ts";
import { detailsPage } from "../dialogs/details.ts";
import { diffPage } from "../dialogs/diff.ts";
import { pickModel } from "../dialogs/model-picker.ts";
import { quotaPage } from "../dialogs/quota.ts";
import { markdownPage, read } from "../dialogs/read.ts";
import { recapsPage } from "../dialogs/recaps.ts";
import { shellPage } from "../dialogs/shell.ts";
import { openScreen } from "../host/open-dialog.ts";
import { openImages, openOutside } from "../host/open-outside.ts";
import { runIdOf } from "../integrations/pi-subagents/runs.ts";
import { RunScreen } from "../subagents/screen.ts";
import { imagesIn } from "../transcript/describe.ts";
import { type Actions, type App, nextModel } from "./app.ts";
import { changeModel, compact } from "./changes.ts";
import type { Composer } from "./composer.ts";

export interface Shell {
  focusSidebar(): void;
  focusComposer(): void;
  /** Another text box like the main one. Undefined before the main one exists. */
  newComposer(
    ...args: [
      tui: ConstructorParameters<typeof Composer>[0],
      keys: ConstructorParameters<typeof Composer>[2],
      hint: string,
    ]
  ): Composer | undefined;
}

export function createActions(
  pi: ExtensionAPI,
  app: App,
  shell: Shell
): Actions {
  /** Failures become a message instead of an unhandled rejection. */
  const attempt = async (
    work: (session: ExtensionContext) => unknown
  ): Promise<void> => {
    const { session } = app;
    if (!session) return;
    try {
      await work(session);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      app.session?.ui.notify(text, "error");
    }
    app.redraw();
  };

  let closeBtw: (() => void) | undefined;
  let confirmingQuit = false;

  const showBtw = async ({ ui }: ExtensionContext) => {
    if (closeBtw) {
      app.redraw();
      return;
    }
    try {
      await openScreen(ui, (tui, keys, close) => {
        const composer = shell.newComposer(
          tui,
          keys,
          "Ask a side question or follow-up"
        );
        if (!composer) throw new Error("Pi's text box is not ready yet.");
        closeBtw = close;
        return new BtwScreen(app, tui, composer, close);
      });
    } finally {
      closeBtw = undefined;
    }
  };

  const showRun = async ({ ui }: ExtensionContext, id: string) => {
    const run = await app.runs.find(id);
    await openScreen(ui, (tui, keys, close) => {
      const composer = shell.newComposer(tui, keys, "Steer it, or just watch");
      if (!composer) throw new Error("Pi's text box is not ready yet.");
      return new RunScreen(app, tui, run, composer, close);
    });
  };

  return {
    chooseModel: () =>
      void attempt(async (session) => {
        const model = await pickModel(session, nextModel(app));
        if (model) await changeModel(pi, app, session, model);
      }),
    compact: () => void attempt((session) => compact(app, session)),
    showContext: () =>
      void attempt(async (session) => {
        const { context } = app.sources;
        const parts = await context.request<Part[]>("parts");
        const { data } = context;
        if (data) {
          await read(session.ui, (open) =>
            contextPage(session, parts, data, open)
          );
        }
      }),
    showQuota: () => void attempt(({ ui }) => read(ui, () => quotaPage(app))),
    showRecaps: () => void attempt(({ ui }) => read(ui, () => recapsPage(app))),
    showCall: (call) =>
      void attempt((session) => {
        const run = runIdOf(call);
        if (run) return showRun(session, run);
        const images = imagesIn(call);
        if (images.length) return openImages(pi, images);
        return read(session.ui, () => callPage(session, call));
      }),
    showThought: (thought) =>
      void attempt(({ ui }) =>
        read(ui, () => markdownPage("Thinking", thought))
      ),
    showRun: (id) => void attempt((session) => showRun(session, id)),
    showShell: (id) =>
      void attempt(({ ui }) => {
        const { shells } = app.sources;
        const stop = () => void attempt(() => shells.request("stop", { id }));
        return read(ui, () => shellPage(app, id, stop));
      }),
    showBtw: () => void attempt((session) => showBtw(session)),
    showDetails: () =>
      void attempt(({ ui }) =>
        read(ui, (open) => {
          const showDiff = async (file: GitFile) => {
            const { git } = app.sources;
            const diff = await git.request<string>("diff", { file });
            open(diffPage(app.getTheme, file.path, diff));
          };
          const showInstruction = async (path: string) => {
            const { context } = app.sources;
            const text = await context.request<string>("instruction", { path });
            open(markdownPage(shortPath(path), text));
          };
          return detailsPage(
            app,
            open,
            (file) => void attempt(() => showDiff(file)),
            (path) => void attempt(() => showInstruction(path))
          );
        })
      ),
    openLink: (url) => void attempt(() => openOutside(pi, [url])),
    useSkill: (name) =>
      void attempt(({ ui }) => {
        ui.pasteToEditor(`/skill:${name} `);
        shell.focusComposer();
      }),
    focusSidebar: () => shell.focusSidebar(),
    confirmQuit: () =>
      void attempt(async (session) => {
        if (confirmingQuit) return;
        confirmingQuit = true;
        try {
          if (await confirmQuit(session.ui, app.working)) {
            session.shutdown();
          }
        } finally {
          confirmingQuit = false;
        }
      }),
  };
}
