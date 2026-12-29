/** Uncommitted files, instructions and plugins, each opening what it names. */
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

import type { GitFile } from "../../../pi-git/src/api.ts";
import type { App } from "../app/app.ts";
import { shortPath } from "../core/format.ts";
import type { Plugin } from "../data/plugins.ts";
import {
  type Element,
  Fg,
  type OpenPage,
  type Page,
  Stack,
  fitPath,
  spread,
} from "../kit/index.ts";
import { fullList } from "../sidebar/sections/list.ts";
import { markdownPage } from "./read.ts";

export function detailsPage(
  app: App,
  open: OpenPage,
  showDiff: (file: GitFile) => void,
  showInstruction: (path: string) => void
): Page {
  const sections = [
    changesSection(app, showDiff),
    instructionsSection(app, showInstruction),
    pluginsSection(app, open),
  ];
  return { title: "Details", children: [new Stack(sections, { gap: 1 })] };
}

/** Uncommitted files. Each opens its diff. Needs pi-git, and a repository. */
function changesSection(app: App, showDiff: (file: GitFile) => void): Element {
  const { getTheme, sources } = app;
  const repository = () => sources.git.data?.repository;
  return fullList<GitFile>(app, {
    title: "Changes",
    empty: "Nothing uncommitted",
    getItems: () => repository()?.files ?? [],
    drawItem: (file, width) => {
      const stat = drawStat(getTheme(), file);
      const path = fitPath(file.path, width - visibleWidth(stat) - 2);
      return {
        lines: [spread(getTheme().fg(Fg.Muted, path), stat, width)],
        onPress: () => showDiff(file),
      };
    },
    isVisible: () => repository() !== undefined,
  });
}

function drawStat(theme: Theme, { state, added, removed }: GitFile): string {
  if (added === undefined) {
    return theme.fg(state === "deleted" ? Fg.Error : Fg.Success, state);
  }
  return `${theme.fg(Fg.Success, `+${added}`)} ${theme.fg(Fg.Error, `-${removed}`)}`;
}

/** Each opens its README. */
function pluginsSection(app: App, open: OpenPage): Element {
  const { getTheme } = app;
  return fullList<Plugin>(app, {
    title: "Plugins",
    empty: "None installed. Add them to ~/.pi/agent/extensions.",
    getItems: () => app.plugins,
    drawItem: ({ name, version, readme }, width) => {
      const theme = getTheme();
      return {
        lines: [
          spread(theme.fg(Fg.Muted, name), theme.fg(Fg.Dim, version), width),
        ],
        onPress: readme ? () => open(markdownPage(name, readme)) : undefined,
      };
    },
  });
}

/** AGENTS.md and similar files the model was given. Needs pi-context. */
function instructionsSection(
  app: App,
  showInstruction: (path: string) => void
): Element {
  const { getTheme, sources } = app;
  return fullList<string>(app, {
    title: "Instructions",
    empty: "No AGENTS.md or similar file applies here.",
    getItems: () => sources.context.data?.instructions ?? [],
    drawItem: (path, width) => ({
      lines: [getTheme().fg(Fg.Muted, fitPath(shortPath(path), width))],
      onPress: () => showInstruction(path),
    }),
    isVisible: () => sources.context.data !== undefined,
  });
}
