/** Commands that moved to the background, and how they ended. Each opens in a popup. */
import type { App } from "../../app/app.ts";
import type { Element } from "../../kit/index.ts";
import { runsSection } from "./runs.ts";

/** Hidden without pi-shells. */
export function shellsSection(app: App): Element {
  const { sources, actions } = app;
  const listed = (running: boolean) =>
    (sources.shells.data?.shells ?? [])
      .filter(({ status }) => (status === "running") === running)
      .map((shell) => ({ ...shell, label: shell.command }));
  return runsSection(app, {
    title: "Shells",
    getActive: () => listed(true),
    getInactive: () => listed(false),
    onOpen: actions.showShell,
    isVisible: () => sources.shells.data !== undefined,
  });
}
