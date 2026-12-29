import type {
  ExtensionUIContext,
  KeybindingsManager,
} from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";

import { type Hoverable, MouseEventType } from "../kit/index.ts";
import { captureOutsideMouse } from "./pi-internals.ts";

export interface DialogHost<T> {
  /** Rows on the screen. */
  getHeight: () => number;
  close: (value?: T) => void;
}

/** Shows a dialog over the chat. Gives its result, or undefined after a click outside. */
export async function openDialog<T>(
  ui: ExtensionUIContext,
  width: number,
  create: (host: DialogHost<T>) => Component & Hoverable
): Promise<T | undefined> {
  let release = () => {};
  try {
    return await ui.custom<T | undefined>(
      (tui, _theme, _keys, done) => {
        const dialog = create({
          getHeight: () => tui.terminal.rows,
          close: done,
        });
        release = captureOutsideMouse(tui, ({ type }) => {
          if (type === MouseEventType.Press) done(undefined);
          else if (dialog.leave?.()) tui.requestRender();
        });
        // Pi can remove the dialog without calling done, such as on /reload.
        return Object.assign(dialog, { dispose: () => release() });
      },
      { overlay: true, overlayOptions: { width, maxHeight: "90%", margin: 1 } }
    );
  } finally {
    release();
  }
}

/** Covers everything until closed. */
export function openScreen(
  ui: ExtensionUIContext,
  create: (tui: TUI, keys: KeybindingsManager, close: () => void) => Component
): Promise<void> {
  return ui.custom<void>(
    (tui, _theme, keys, done) => create(tui, keys, () => done()),
    {
      overlay: true,
      overlayOptions: { width: "100%", anchor: "top-left" },
    }
  );
}
