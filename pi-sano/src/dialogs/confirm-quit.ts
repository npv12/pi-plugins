/** Confirmation dialog shown when pressing Ctrl+C to quit Pi. */
import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { matchesKey } from "@earendil-works/pi-tui";

import { openDialog } from "../host/open-dialog.ts";
import { Button, Columns, Dialog, Fg, Paragraph } from "../kit/index.ts";

const WIDTH = 64;

export function confirmQuit(
  ui: ExtensionUIContext,
  working: boolean
): Promise<boolean> {
  return openDialog<boolean>(ui, WIDTH, ({ getHeight, close }) =>
    quitDialog(() => ui.theme, working, getHeight, close)
  ).then((confirmed) => confirmed === true);
}

export function quitDialog(
  getTheme: () => ExtensionUIContext["theme"],
  working: boolean,
  getHeight: () => number,
  close: (confirmed?: boolean) => void
): Dialog {
  const prompt = new Paragraph(() => [
    getTheme().fg(
      Fg.Text,
      working
        ? "The agent is still working. Are you sure you want to quit?"
        : "Are you sure you want to quit?"
    ),
    "",
  ]);
  const cancel = new Button(getTheme, {
    label: "Cancel",
    onPress: () => close(false),
  });
  const quit = new Button(getTheme, {
    label: "Quit",
    danger: true,
    onPress: () => close(true),
  });

  const dialog: Dialog = new Dialog(getTheme, {
    title: "Quit Pi?",
    hints: "y quit   n / esc cancel   ←→ choose   enter confirm",
    children: [prompt, new Columns([{ child: cancel }, { child: quit }])],
    getHeight,
    onClose: () => close(false),
    onKey: (data) => {
      if (data === "y" || data === "Y") {
        close(true);
        return true;
      }
      if (data === "n" || data === "N") {
        close(false);
        return true;
      }
      if (matchesKey(data, "ctrl+c")) {
        return true;
      }
      if (matchesKey(data, "left") || matchesKey(data, "shift+tab")) {
        dialog.handleInput("\x1b[A");
        return true;
      }
      if (matchesKey(data, "right") || matchesKey(data, "tab")) {
        dialog.handleInput("\x1b[B");
        return true;
      }
      return false;
    },
  });
  return dialog;
}
