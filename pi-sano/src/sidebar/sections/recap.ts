/** What the agent has been doing, in a sentence. Clicking the title writes a new one. */
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

import type { App } from "../../app/app.ts";
import { clean } from "../../core/format.ts";
import {
  Body,
  type Element,
  Fg,
  Header,
  Paragraph,
  Rows,
  Stack,
} from "../../kit/index.ts";

const MAX_LINES = 5;

/** Hidden without pi-recap. */
export function recapSection({
  getTheme,
  sources: { recap },
  actions,
  redraw,
}: App): Element {
  const hasHistory = () => Boolean(recap.data?.history.length);
  const header = new Header(getTheme, {
    title: "Recap",
    onPress: () => void recap.refresh("generate"),
    onOpen: actions.showRecaps,
    canOpen: hasHistory,
    busy: { isBusy: () => recap.data?.writing === true, redraw },
  });
  const text = new Rows(getTheme, (width) => {
    const lines = wrapTextWithAnsi(
      clean(recap.data?.text ?? "Nothing yet"),
      width
    );
    if (lines.length > MAX_LINES) {
      const last = truncateToWidth(lines[MAX_LINES - 1]!, width - 3, "");
      lines.splice(MAX_LINES - 1, Infinity, `${last.trimEnd()}...`);
    }
    return [
      {
        lines: lines.map((line) => getTheme().fg(Fg.Muted, line)),
        onPress: hasHistory() ? actions.showRecaps : undefined,
      },
    ];
  });
  const problem = new Paragraph(() => {
    const why = recap.data?.problem ?? recap.problem;
    return why ? [getTheme().fg(Fg.Muted, `Recap failed: ${clean(why)}`)] : [];
  });
  return new Stack([header, new Body([text, problem])], {
    isVisible: () => recap.data !== undefined,
  });
}
