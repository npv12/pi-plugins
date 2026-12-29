import type { Element } from "./element.ts";
import { Stack } from "./stack.ts";

const INDENT = 2;

/** What goes under a header: its children, indented. */
export class Body extends Stack {
  constructor(children: readonly Element[]) {
    super(children, { indent: INDENT });
  }
}
