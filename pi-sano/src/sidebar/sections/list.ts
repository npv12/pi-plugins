/** A section that shows its first few rows, with a button for the rest. */
import type { App } from "../../app/app.ts";
import { toggleExpanded } from "../../app/app.ts";
import {
  Body,
  Button,
  DEFAULT_BUTTON_OPTIONS,
  type Element,
  Fg,
  Header,
  Paragraph,
  type Row,
  Rows,
  Stack,
} from "../../kit/index.ts";

const FIRST_ROWS = 5;

export interface ListOptions<Item> {
  title: string;
  /** Said when there are no items. */
  empty: string;
  getItems: () => readonly Item[];
  drawItem: (item: Item, width: number) => Row;
  isVisible?: () => boolean;
}

export function listSection<Item>(
  app: App,
  options: ListOptions<Item>
): Element {
  const { title, getItems, isVisible } = options;
  return new Stack(
    [
      list(app, options, () => firstRows(app, title, getItems())),
      moreButton(app, title, () => getItems().length),
    ],
    { gap: 1, isVisible }
  );
}

/** The same with every row, for popups. */
export const fullList = <Item>(app: App, options: ListOptions<Item>): Element =>
  list(app, options, options.getItems);

function list<Item>(
  { getTheme }: App,
  { title, empty, getItems, drawItem, isVisible }: ListOptions<Item>,
  getShown: () => readonly Item[]
): Element {
  const rows = new Rows(getTheme, (width) =>
    getShown().map((item) => drawItem(item, width))
  );
  const nothing = new Paragraph(() =>
    getItems().length ? [] : [getTheme().fg(Fg.Muted, empty)]
  );
  const header = new Header(getTheme, {
    title,
    getAside: () => String(getItems().length || ""),
  });
  return new Stack([header, new Body([rows, nothing])], { isVisible });
}

export const firstRows = <Item>(
  { expanded }: App,
  key: string,
  items: readonly Item[]
): readonly Item[] => (expanded.has(key) ? items : items.slice(0, FIRST_ROWS));

/** Shows or hides the rest of a list. Hidden itself when everything fits. */
export function moreButton(
  app: App,
  key: string,
  getTotal: () => number
): Element {
  const button = new Button(app.getTheme, {
    ...DEFAULT_BUTTON_OPTIONS,
    label: () =>
      app.expanded.has(key)
        ? "View less"
        : `View ${getTotal() - FIRST_ROWS} more`,
    onPress: () => toggleExpanded(app, key),
  });
  return new Stack([button], { isVisible: () => getTotal() > FIRST_ROWS });
}
