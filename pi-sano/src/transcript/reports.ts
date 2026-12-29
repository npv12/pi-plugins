/** Draws messages that report finished work as entries in the group. */
import type { MessageRenderer, Theme } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";

import { Fg } from "../kit/index.ts";
import { toolLabel, toolTarget } from "./describe.ts";
import type { Call } from "./groups.ts";
import { ToolView, type TranscriptDeps } from "./tool-renderer.ts";

export function createReportRenderer(
  deps: TranscriptDeps,
  getCwd: () => string
): MessageRenderer {
  const views = new WeakMap<Call, ToolView>();

  return ({ customType, details }, { expanded, outputPad }, theme) => {
    const calls = deps.groups.report(customType, details);
    if (!calls) return undefined;
    const shown = calls.map((call) => {
      const name = toolLabel(call.name);
      const title = `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${toolTarget(call.args, getCwd())}`;
      const context = {
        cwd: getCwd(),
        expanded,
        outputPad,
      } as ConstructorParameters<typeof ToolView>[4];
      const native = {
        renderCall: (_args: unknown, now: Theme) =>
          new Text(now.bold(now.fg(Fg.ToolTitle, title)), 0, 0),
      };
      const view =
        views.get(call) ?? new ToolView(deps, native, call, theme, context);
      view.updateCall(call, theme, context);
      views.set(call, view);
      return view;
    });
    return {
      invalidate() {},
      render: (width) => shown.flatMap((view) => view.render(width)),
      // Only the first can head a group, so only that one has rows to click.
      handleMouse: (event) => shown[0]?.handleMouse(event),
    };
  };
}
