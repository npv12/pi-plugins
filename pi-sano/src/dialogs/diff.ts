import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";

import { clean } from "../core/format.ts";
import { Fg, type Page, Paragraph } from "../kit/index.ts";

/** A diff as Git writes it. */
export function diffPage(
  getTheme: () => Theme,
  path: string,
  diff: string
): Page {
  const lines = clean(diff).split("\n");
  const draw = () => lines.map((line) => getTheme().fg(colorOf(line), line));
  return { title: path, children: [new Paragraph(draw)] };
}

const ABOUT_THE_FILE = /^(diff |index |--- |\+\+\+ |new file|deleted file|@@)/;

function colorOf(line: string): ThemeColor {
  if (ABOUT_THE_FILE.test(line)) return Fg.Dim;
  if (line.startsWith("+")) return "toolDiffAdded";
  return line.startsWith("-") ? "toolDiffRemoved" : Fg.Text;
}
