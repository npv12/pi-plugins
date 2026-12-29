/** The model the next request will use. Opens the picker. */
import { type App, nextModelName } from "../../app/app.ts";
import { type Element, Field, Header, Stack } from "../../kit/index.ts";

export function modelSection(app: App): Element {
  const { getTheme, actions } = app;
  return new Stack([
    new Header(getTheme, {
      title: "Model",
      getAside: () => (app.pending.model ? "after this run" : ""),
    }),
    new Field(getTheme, {
      value: () => nextModelName(app) ?? "Choose a model",
      onPress: actions.chooseModel,
    }),
  ]);
}
