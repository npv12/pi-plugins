/** How full the context window is, and how fast and costly the session has been. */
import type { App } from "../../app/app.ts";
import { percent, tokens } from "../../core/format.ts";
import {
  Body,
  Button,
  Columns,
  DEFAULT_BUTTON_OPTIONS,
  type Element,
  Header,
  Rows,
  Stack,
  fact,
  heat,
  heatMeter,
} from "../../kit/index.ts";

/** Subagents that cost less are not worth a line. */
const CENT = 0.01;

export function contextSection(app: App): Element {
  const { getTheme, actions, sources, runs } = app;
  const window = () => app.session?.getContextUsage();
  const ratio = () => (window()?.percent ?? 0) / 100;
  /** The details come from pi-context. */
  const hasDetails = () => sources.context.data !== undefined;

  const header = new Header(getTheme, {
    title: "Context",
    getAside: () =>
      window()?.percent == null
        ? "-"
        : heat(getTheme(), ratio())(percent(ratio())),
  });
  const bar = new Rows(getTheme, (width) => [
    { lines: [heatMeter(getTheme(), ratio(), width)] },
  ]);
  const facts = new Rows(getTheme, (width) => {
    const now = window();
    const size = now?.contextWindow ?? app.session?.model?.contextWindow;
    const count = `${tokens(now?.tokens)} of ${tokens(size)}`;
    const facts: Array<[name: string, value: string]> = [["Tokens", count]];
    const { data } = sources.context;
    if (data) {
      const { cacheRate, rate, cost } = data.usage;
      facts.push(
        ["Cache hit", percent(cacheRate, 1)],
        ["Speed", rate ? `${rate.toFixed(1)} tokens/s` : "-"],
        ["Cost", cost ? dollars(cost) : "-"]
      );
      const spent = runs.cost();
      if (spent >= CENT) facts.push(["Subagent cost", dollars(spent)]);
    }
    return [{ lines: facts.map((each) => fact(getTheme(), width, ...each)) }];
  });
  const buttons = new Columns([
    {
      child: new Button(getTheme, {
        ...DEFAULT_BUTTON_OPTIONS,
        label: "Details",
        onPress: actions.showContext,
      }),
      isVisible: hasDetails,
    },
    {
      child: new Button(getTheme, {
        ...DEFAULT_BUTTON_OPTIONS,
        label: () => {
          if (app.compacting) return "Compacting";
          return app.pending.compact ? "Compact queued" : "Compact";
        },
        onPress: actions.compact,
      }),
    },
  ]);
  return new Stack([new Stack([header, bar, new Body([facts])]), buttons], {
    gap: 1,
  });
}

const dollars = (amount: number): string => `$${amount.toFixed(2)}`;
