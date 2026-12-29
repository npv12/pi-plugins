/** Every model, or only the ones chosen with /scoped-models. */
import type {
  ExtensionContext,
  ExtensionUIContext,
  Theme,
} from "@earendil-works/pi-coding-agent";
import {
  fuzzyFilter,
  matchesKey,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

import type { Model } from "../app/app.ts";
import { tokens } from "../core/format.ts";
import { openDialog } from "../host/open-dialog.ts";
import {
  Dialog,
  Fg,
  Paragraph,
  type Row,
  Rows,
  SearchBar,
  Stack,
  Switch,
  spread,
} from "../kit/index.ts";

const WIDTH = 72;
type Scope = "scoped" | "all";

export function pickModel(
  session: ExtensionContext,
  current: Model | undefined
): Promise<Model | undefined> {
  const { ui } = session;
  return openDialog<Model>(ui, WIDTH, ({ getHeight, close }) =>
    modelPicker(session, current, getHeight, close)
  );
}

export function modelPicker(
  session: Pick<ExtensionContext, "scopedModels" | "modelRegistry"> & {
    ui: Pick<ExtensionUIContext, "theme">;
  },
  current: Model | undefined,
  getHeight: () => number,
  close: (model?: Model) => void
): Dialog {
  const { ui, modelRegistry } = session;
  const getTheme = () => ui.theme;
  const models: Record<Scope, Model[]> = {
    scoped: session.scopedModels.map(({ model }) => model),
    all: modelRegistry.getAvailable(),
  };
  let scope: Scope = models.scoped.length ? "scoped" : "all";

  const provider = (model: Model) =>
    modelRegistry.getProviderDisplayName(model.provider);
  const search = new SearchBar(getTheme, { placeholder: "Search models" });
  const found = () =>
    fuzzyFilter(
      models[scope],
      search.text,
      (model) => `${model.name} ${provider(model)}`
    );

  const rows = new Rows(getTheme, (width) =>
    found().map((model): Row => {
      const isCurrent =
        model.id === current?.id && model.provider === current.provider;
      const note = `${provider(model)}  ${tokens(model.contextWindow)}`;
      return {
        lines: [drawModel(getTheme(), model.name, note, isCurrent, width)],
        onPress: () => close(model),
        preferred: isCurrent && !search.text,
      };
    })
  );
  const nothing = new Paragraph(() => {
    if (found().length) return [];
    const none =
      scope === "scoped" && !models.scoped.length
        ? "No scoped models yet. Choose some with /scoped-models."
        : "No matches";
    return [getTheme().fg(Fg.Muted, none)];
  });
  const choice = new Switch<Scope>(getTheme, {
    options: [
      { id: "scoped", label: `Scoped ${models.scoped.length}` },
      { id: "all", label: `All ${models.all.length}` },
    ],
    getActive: () => scope,
    onSelect: (next) => {
      scope = next;
      dialog.reset();
    },
  });
  const dialog: Dialog = new Dialog(getTheme, {
    title: "Model",
    hints: "tab scoped/all   ↑↓ move   enter select   esc close",
    search,
    pinned: [choice],
    children: [new Stack([rows, nothing])],
    getHeight,
    onClose: () => close(),
    onKey: (data) => {
      if (!matchesKey(data, "tab") && !matchesKey(data, "shift+tab")) {
        return false;
      }
      choice.next();
      return true;
    },
  });
  return dialog;
}

function drawModel(
  theme: Theme,
  name: string,
  note: string,
  isCurrent: boolean,
  width: number
): string {
  const mark = theme.fg(isCurrent ? Fg.Success : Fg.Dim, isCurrent ? "●" : "○");
  const title = `${mark} ${theme.fg(Fg.Text, name)}`;
  const room = Math.max(0, width - visibleWidth(title) - 2);
  const beside = theme.fg(Fg.Dim, truncateToWidth(note, room, "..."));
  return spread(title, beside, width);
}
