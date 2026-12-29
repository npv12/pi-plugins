/** Every limit of every provider. */
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

import type { Limit, ProviderQuota } from "../../../pi-quota/src/api.ts";
import type { App } from "../app/app.ts";
import { duration, until } from "../core/format.ts";
import {
  Fg,
  type Page,
  Rows,
  leftColor,
  leftMeter,
  spread,
} from "../kit/index.ts";

const LABEL = 14;
/** "100% left" and "resets in 23h 59m", with space around them. */
const LEFT = 10;
const RESET = 19;
/** Fresher than this needs no mention. */
const RECENT = 60_000;

export function quotaPage({ getTheme, sources }: App): Page {
  const shown = () =>
    (sources.quota.data?.providers ?? []).filter(
      ({ limits, problem }) => limits.length || problem
    );
  const rows = new Rows(getTheme, (width) =>
    shown().map((provider, index) => ({
      lines: [
        ...(index ? [""] : []),
        ...providerLines(getTheme(), provider, width),
      ],
    }))
  );
  return { title: "Quota", children: [rows] };
}

function providerLines(
  theme: Theme,
  provider: ProviderQuota,
  width: number
): string[] {
  const { name, account, current, problem, checkedAt, limits } = provider;
  const title = [
    theme.bold(theme.fg(Fg.Text, name)),
    account && theme.fg(Fg.Muted, account),
    current && `${theme.fg(Fg.Success, "●")} ${theme.fg(Fg.Muted, "in use")}`,
  ];
  const age = checkedAt ? Date.now() - checkedAt : 0;
  const checked = age > RECENT ? `checked ${duration(age)} ago` : "";
  return [
    spread(title.filter(Boolean).join(" "), theme.fg(Fg.Dim, checked), width),
    ...(problem ? [theme.fg(Fg.Error, problem)] : []),
    ...limits.map((limit) => limitLine(theme, limit, width)),
  ];
}

function limitLine(theme: Theme, limit: Limit, width: number): string {
  const { label, percentLeft, value, resetsAt } = limit;
  const name = theme.fg(Fg.Muted, label);
  if (percentLeft === undefined) {
    return spread(name, theme.fg(Fg.Muted, value ?? ""), width);
  }
  const reset = until(resetsAt);
  const left = `${Math.round(percentLeft)}% left`.padStart(LEFT);
  const resets = (reset && `resets in ${reset}`).padStart(RESET);
  const column = Math.max(LABEL, visibleWidth(label) + 1);
  const bar = Math.max(0, width - column - LEFT - RESET);
  return (
    spread(name, "", column) +
    leftMeter(theme, percentLeft, bar) +
    theme.fg(leftColor(percentLeft), left) +
    theme.fg(Fg.Dim, resets)
  );
}
