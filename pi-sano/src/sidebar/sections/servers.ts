/** MCP servers, and whether each one works. */
import type { ThemeColor } from "@earendil-works/pi-coding-agent";

import type { App } from "../../app/app.ts";
import { listSection } from "../../app/list.ts";
import type { Server } from "../../data/servers.ts";
import { type Element, Fg, spread } from "../../kit/index.ts";

const STATES: Record<Server["state"], { word: string; color: ThemeColor }> = {
  connected: { word: "Connected", color: Fg.Success },
  connecting: { word: "Connecting", color: Fg.Warning },
  "sign-in": { word: "Needs sign-in", color: Fg.Warning },
  failed: { word: "Failed", color: Fg.Error },
  off: { word: "Not connected", color: Fg.Muted },
  disabled: { word: "Disabled", color: Fg.Muted },
};

export function serversSection(app: App): Element {
  return listSection<Server>(app, {
    title: "MCP",
    empty: "None configured",
    getItems: () => app.servers.all,
    drawItem: ({ name, state }, width) => {
      const theme = app.getTheme();
      const { word, color } = STATES[state];
      const left = `${theme.fg(color, "•")} ${theme.bold(theme.fg(Fg.Text, name))}`;
      return { lines: [spread(left, theme.fg(Fg.Muted, ` ${word}`), width)] };
    },
  });
}
