/** What is left of each plan: a line per provider, with the limit that runs out first. */
import type { Theme } from "@earendil-works/pi-coding-agent";

import type { ProviderQuota } from "../../../../pi-quota/src/api.ts";
import type { App } from "../../app/app.ts";
import { until } from "../../core/format.ts";
import {
  Body,
  type Element,
  Fg,
  Header,
  Paragraph,
  Rows,
  Stack,
  leftColor,
  spread,
} from "../../kit/index.ts";

/** Hidden without pi-quota. Clicking the title checks again. */
export function quotaSection({
  getTheme,
  sources: { quota },
  actions,
  redraw,
}: App): Element {
  const all = () => quota.data?.providers ?? [];
  /** Signed in, and with something to say. */
  const shown = () =>
    all().filter(({ limits, problem }) => limits.length || problem);
  const isFirstCheck = () =>
    !shown().length && all().some(({ checking }) => checking);

  const header = new Header(getTheme, {
    title: "Quota",
    onPress: () => void quota.refresh("refresh"),
    onOpen: actions.showQuota,
    canOpen: () => shown().length > 0,
    busy: { isBusy: () => quota.busy || isFirstCheck(), redraw },
  });
  const rows = new Rows(getTheme, (width) => {
    const providers = shown();
    const cells = providers.map(cellsOf);
    const widths = [0, 1, 2].map((column) =>
      Math.max(0, ...cells.map((row) => row[column]!.length))
    );
    return providers.map((provider, index) => ({
      lines: [
        drawProvider(
          getTheme(),
          provider,
          shortName(provider, providers),
          cells[index]!.map((cell, column) => cell.padStart(widths[column]!)),
          width
        ),
      ],
      onPress: actions.showQuota,
    }));
  });
  const note = new Paragraph(() => {
    if (quota.problem) return [getTheme().fg(Fg.Muted, quota.problem)];
    if (shown().length || isFirstCheck()) return [];
    return [getTheme().fg(Fg.Muted, "No provider with limits is signed in.")];
  });
  return new Stack([header, new Body([rows, note])], {
    isVisible: () => quota.data !== undefined || quota.problem !== undefined,
  });
}

const tightestOf = ({ limits, tightest }: ProviderQuota) =>
  limits.find(({ id }) => id === tightest);

/** The period, the time until it starts again, and what is left. */
function cellsOf(provider: ProviderQuota): string[] {
  const limit = tightestOf(provider);
  if (!limit) return ["", "", ""];
  const left =
    limit.percentLeft === undefined
      ? (limit.value ?? "")
      : `${Math.round(limit.percentLeft)}%`;
  return [limit.window ?? "", until(limit.resetsAt), left];
}

/** With its account only when another entry has the same name. */
function shortName(
  provider: ProviderQuota,
  all: readonly ProviderQuota[]
): string {
  const { name, account } = provider;
  const isShared = all.some(
    (other) => other !== provider && other.name === name
  );
  return isShared && account ? `${name} ${account}` : name;
}

function drawProvider(
  theme: Theme,
  provider: ProviderQuota,
  name: string,
  [window, reset, left]: string[],
  width: number
): string {
  const title = provider.current
    ? `${theme.fg(Fg.Text, name)} ${theme.fg(Fg.Success, "●")}`
    : theme.fg(Fg.Muted, name);
  const limit = tightestOf(provider);
  if (!limit) {
    return spread(title, theme.fg(Fg.Error, ` ${provider.problem}`), width);
  }
  const { percentLeft } = limit;
  const color = percentLeft === undefined ? Fg.Muted : leftColor(percentLeft);
  // A failed check leaves older numbers, which are then dimmed.
  const amount = theme.fg(provider.problem ? Fg.Dim : color, left!);
  const times = theme.fg(Fg.Dim, `${window}  ${reset}`);
  return spread(title, ` ${times}  ${amount}`, width);
}
