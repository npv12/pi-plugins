/** A command in the background: how it goes, and its output as it comes. */
import type { App } from "../app/app.ts";
import { clean, cleanLine } from "../core/format.ts";
import {
  Button,
  ButtonTone,
  DEFAULT_BUTTON_OPTIONS,
  Fg,
  type Page,
  Paragraph,
  Stack,
} from "../kit/index.ts";
import { runTime, runWord } from "../subagents/state.ts";

export function shellPage(app: App, id: string, onStop: () => void): Page {
  const { getTheme, sources } = app;
  const find = () => sources.shells.data?.shells.find((it) => it.id === id);
  const stop = new Button(getTheme, {
    ...DEFAULT_BUTTON_OPTIONS,
    label: "Stop",
    tone: ButtonTone.Danger,
    onPress: onStop,
  });
  const text = new Paragraph(() => {
    const shell = find();
    if (!shell) return [];
    const theme = getTheme();
    const lines = (value: string, color: typeof Fg.Text | typeof Fg.Muted) =>
      clean(value)
        .split("\n")
        .map((line) => theme.fg(color, line));
    return [
      `${runWord(theme, shell)} ${theme.fg(Fg.Dim, runTime(shell))}`,
      "",
      // The title has only the first line.
      ...(shell.command.includes("\n")
        ? [...lines(shell.command, Fg.Muted), ""]
        : []),
      ...lines(shell.output || "No output yet", Fg.Text),
    ];
  });
  return {
    title: cleanLine(find()?.command ?? ""),
    children: [
      new Stack([stop, new Paragraph(() => [""])], {
        isVisible: () => find()?.status === "running",
      }),
      text,
    ],
  };
}
