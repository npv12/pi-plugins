/** What the work links to and draws on. */
import { truncateToWidth } from "@earendil-works/pi-tui";

import type { Link, LinkState, Service } from "../../../../pi-links/src/api.ts";
import type { App } from "../../app/app.ts";
import {
  Button,
  DEFAULT_BUTTON_OPTIONS,
  type Element,
  Fg,
  paintHex,
} from "../../kit/index.ts";
import { listSection } from "./list.ts";

interface Mark {
  icon: string;
  color: string;
}

/** The icons (Nerd Font) and colors of opencode-links. */
const SERVICES: Record<Service, Mark> = {
  github: { icon: "\uE717", color: "#a6e3a1" },
  jira: { icon: "\uE75C", color: "#89b4fa" },
  linear: { icon: "\u{F050C}", color: "#b4befe" },
  notion: { icon: "\uE848", color: "#a6adc8" },
};

const STATES: Record<LinkState, Mark> = {
  open: { icon: "●", color: "#a6e3a1" },
  done: { icon: "✓", color: "#cba6f7" },
  closed: { icon: "✕", color: "#f38ba8" },
  draft: { icon: "◌", color: "#7f849c" },
};

/** Pull requests, issues, tickets and pages from the conversation. Needs pi-links. */
export function linksSection(app: App): Element {
  const { sources, actions } = app;
  return listSection<Link>(app, {
    title: "Links",
    empty: "GitHub, Jira, Linear and Notion links will be listed here.",
    getItems: () => sources.links.data?.links ?? [],
    drawItem: (link, width) => ({
      lines: [drawLink(app, link, width, false)],
      activeLines: [drawLink(app, link, width, true)],
      onPress: () => actions.openLink(link.url),
    }),
    isVisible: () => sources.links.data !== undefined,
  });
}

function drawLink(
  { getTheme, sources }: App,
  { service, url, label, title, state }: Link,
  width: number,
  isActive: boolean
): string {
  const mark = state ? STATES[state] : SERVICES[service];
  // The repository goes without saying when it is this one.
  const here = sources.git.data?.repository?.github?.toLowerCase();
  const isHere =
    here && url.toLowerCase().startsWith(`https://github.com/${here}/`);
  const name = isHere ? label.replace(/^\S+ /, "") : label;
  const white = (text: string) => getTheme().fg(Fg.Text, text);
  const text = truncateToWidth(
    title
      ? `${paintHex(SERVICES[service].color, name)} ${white(title)}`
      : white(name),
    width - 2,
    "..."
  );
  return `${paintHex(mark.color, mark.icon)} ${isActive ? getTheme().underline(text) : text}`;
}

/** The loaded ones. Clicking one adds it to the text box. Needs pi-context. */
export function skillsSection(app: App): Element {
  const { getTheme, sources, actions } = app;
  return listSection<string>(app, {
    title: "Skills",
    empty: "Skills are listed here once loaded.",
    getItems: () => sources.context.data?.skills ?? [],
    drawItem: (name) => ({
      lines: [getTheme().fg(Fg.Muted, name)],
      onPress: () => actions.useSkill(name),
    }),
    isVisible: () => sources.context.data !== undefined,
  });
}

export function serversSection(app: App): Element {
  return listSection<string>(app, {
    title: "MCP servers",
    empty: "None configured",
    getItems: () => app.servers,
    drawItem: (name) => ({ lines: [app.getTheme().fg(Fg.Muted, name)] }),
  });
}

/** Opens the changes, instructions and plugins. */
export const moreDetailsButton = ({ getTheme, actions }: App): Element =>
  new Button(getTheme, {
    ...DEFAULT_BUTTON_OPTIONS,
    label: "More details",
    onPress: () => actions.showDetails(),
  });
