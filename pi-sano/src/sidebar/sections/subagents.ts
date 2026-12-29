/** Subagents at work, and the ones that are done. Each opens over the whole screen. */
import type { App } from "../../app/app.ts";
import { type Run, isActive } from "../../integrations/pi-subagents/runs.ts";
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
import { runIcon, runTime } from "../../subagents/state.ts";
import { firstRows, moreButton } from "./list.ts";

const KEY = "Subagents";
type Shown = "active" | "inactive";

/** Hidden without pi-subagents. */
export function subagentsSection(app: App): Element {
  const { getTheme, runs, actions } = app;
  let shown: Shown = "active";

  /** Running ones first, then the queue in the order it will start. */
  const active = () => {
    const all = runs.all().filter(isActive);
    const queued = all.filter(({ status }) => status === "queued");
    const running = all.filter(({ status }) => status !== "queued");
    return [...running, ...queued.reverse()];
  };
  const inactive = () => runs.all().filter((run) => !isActive(run));
  const listed = () =>
    shown === "active" ? firstRows(app, KEY, active()) : inactive();

  const tabs = new Switch<Shown>(getTheme, {
    options: [
      { id: "active", label: () => counted("Active", active()) },
      { id: "inactive", label: () => counted("Inactive", inactive()) },
    ],
    getActive: () => shown,
    onSelect: (id) => (shown = id),
  });
  const rows = new Rows(getTheme, (width) =>
    listed().map((run) => {
      const theme = getTheme();
      const color = isActive(run) ? Fg.Text : Fg.Muted;
      const name = `${runIcon(theme, run)} ${theme.fg(color, run.description)}`;
      const time = run.status === "queued" ? "queued" : runTime(run);
      return {
        lines: [spread(name, theme.fg(Fg.Dim, ` ${time}`), width)],
        onPress: () => actions.showRun(run.id),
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
      new Header(getTheme, { title: "Subagents" }),
      tabs,
      new Body([rows, nothing]),
      moreButton(app, KEY, () => (shown === "active" ? active().length : 0)),
    ],
    { gap: 1, isVisible: () => runs.connected }
  );
}

const counted = (label: string, { length }: readonly Run[]): string =>
  length ? `${label} ${length}` : label;
