/** Read-only popups. */
import {
  type ExtensionUIContext,
  getMarkdownTheme,
} from "@earendil-works/pi-coding-agent";
import { Markdown } from "@earendil-works/pi-tui";

import { clean } from "../core/format.ts";
import { openDialog } from "../host/open-dialog.ts";
import {
  Fg,
  type OpenPage,
  type Page,
  Paragraph,
  Reader,
} from "../kit/index.ts";

const WIDTH = 100;

export async function read(
  ui: ExtensionUIContext,
  page: (open: OpenPage) => Page
): Promise<void> {
  await openDialog(
    ui,
    WIDTH,
    ({ getHeight, close }) =>
      new Reader(() => ui.theme, { page, getHeight, onClose: () => close() })
  );
}

export function textPage(
  { theme }: ExtensionUIContext,
  title: string,
  text: string
): Page {
  const lines = clean(text)
    .split("\n")
    .map((line) => theme.fg(Fg.Text, line));
  return { title, children: [new Paragraph(() => lines)] };
}

export const markdownPage = (title: string, text: string): Page => ({
  title,
  children: [new Markdown(text, 0, 0, getMarkdownTheme())],
});
