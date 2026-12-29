/** Parallel side conversation status. Clicking opens the BTW screen. */
import { truncateToWidth } from "@earendil-works/pi-tui";

import type { App } from "../../app/app.ts";
import { cleanLine, plural } from "../../core/format.ts";
import {
  Body,
  type Element,
  Fg,
  Header,
  Rows,
  Stack,
} from "../../kit/index.ts";

/** Hidden without pi-btw. */
export function btwSection({
  getTheme,
  sources: { btw },
  actions,
  redraw,
}: App): Element {
  const header = new Header(getTheme, {
    title: "Side chat",
    onPress: actions.showBtw,
    busy: { isBusy: () => btw.data?.status === "running", redraw },
  });
  const body = new Rows(getTheme, (width) => {
    const data = btw.data;
    if (!data) return [];
    const theme = getTheme();
    const userMessages = data.messages.filter((m) => m.role === "user");
    if (!userMessages.length) {
      return [
        {
          lines: [theme.fg(Fg.Muted, "Ask with /btw or Alt+/")],
          onPress: actions.showBtw,
        },
      ];
    }
    const lastQuestion = cleanLine(userMessages.at(-1)!.text);
    const meta = [
      data.mode,
      plural(userMessages.length, "turn"),
      ...(data.status === "running" ? ["answering"] : []),
      ...(data.status === "error" ? ["error"] : []),
    ].join(" · ");
    return [
      {
        lines: [
          truncateToWidth(theme.fg(Fg.Text, lastQuestion), width, "..."),
          truncateToWidth(
            theme.fg(data.status === "running" ? Fg.Warning : Fg.Dim, meta),
            width,
            "..."
          ),
        ],
        onPress: actions.showBtw,
      },
    ];
  });
  return new Stack([header, new Body([body])], {
    isVisible: () => btw.data !== undefined,
  });
}
