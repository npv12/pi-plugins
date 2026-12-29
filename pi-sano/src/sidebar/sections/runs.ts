/** Work that goes on beside the chat: what is active, and what is done. */
import type { App } from "../../app/app.ts";
import { cleanLine } from "../../core/format.ts";
import {
  Body,
  type Element,
  Fg,
  Header,
  Paragraph,
  Rows,
  Stack,
  Switch,
  spread,
} from "../../kit/index.ts";
import { type State, runIcon, runTime } from "../../subagents/state.ts";
import { firstRows, moreButton } from "./list.ts";

type Shown = "active" | "inactive";

export interface RunRow extends State {
  id: string;
  label: string;
}

export interface RunsOptions {
  title: string;
  getActive: () => readonly RunRow[];
  getInactive: () => readonly RunRow[];
  onOpen: (id: string) => void;
  isVisible: () => boolean;
}

export function runsSection(app: App, options: RunsOptions): Element {
  const { getTheme } = app;
  const { title, getActive, getInactive, onOpen, isVisible } = options;
  let shown: Shown = "active";
  const listed = () =>
    shown === "active" ? firstRows(app, title, getActive()) : getInactive();

  const tabs = new Switch<Shown>(getTheme, {
    options: [
      { id: "active", label: () => counted("Active", getActive()) },
      { id: "inactive", label: () => counted("Inactive", getInactive()) },
    ],
    getActive: () => shown,
    onSelect: (id) => (shown = id),
  });
  const rows = new Rows(getTheme, (width) =>
    listed().map((run) => {
      const theme = getTheme();
      const color = shown === "active" ? Fg.Text : Fg.Muted;
      const name = `${runIcon(theme, run)} ${theme.fg(color, cleanLine(run.label))}`;
      const time = run.status === "queued" ? "queued" : runTime(run);
      return {
        lines: [spread(name, theme.fg(Fg.Dim, ` ${time}`), width)],
        onPress: () => onOpen(run.id),
      };
    })
  );
  const nothing = new Paragraph(() => {
    if (listed().length) return [];
    const none = shown === "active" ? "None running" : "None yet";
    return [getTheme().fg(Fg.Muted, none)];
  });
  return new Stack(
    [
      new Header(getTheme, { title }),
      tabs,
      new Body([rows, nothing]),
      moreButton(app, title, () =>
        shown === "active" ? getActive().length : 0
      ),
    ],
    { gap: 1, isVisible }
  );
}

const counted = (label: string, { length }: readonly RunRow[]): string =>
  length ? `${label} ${length}` : label;
