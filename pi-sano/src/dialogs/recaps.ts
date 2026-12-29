import type { App } from "../app/app.ts";
import { clean, clock } from "../core/format.ts";
import { Fg, type Page, Paragraph } from "../kit/index.ts";

/** Every recap of this session, newest first. */
export function recapsPage({ getTheme, sources }: App): Page {
  const lines = () => {
    const theme = getTheme();
    const all = [...(sources.recap.data?.history ?? [])].reverse();
    return all.flatMap(({ text, at }, index) => [
      ...(index ? [""] : []),
      theme.bold(theme.fg(Fg.Text, clock(at))),
      ...clean(text)
        .split("\n")
        .map((line) => theme.fg(Fg.Muted, line)),
    ]);
  };
  return { title: "Recap", children: [new Paragraph(lines)] };
}
