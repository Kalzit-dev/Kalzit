import type { ExampleSpec } from "./types";

export const CONTEXT_TEXT = {
  en: {
    list: "Dashboards",
    title: "Service health",
    meta: "Right-click, long-press, or focus and press Shift+F10",
  },
  de: {
    list: "Dashboards",
    title: "Zustand der Dienste",
    meta: "Rechtsklick, lange drücken oder fokussieren und Umschalt+F10",
  },
};

export const spec: ExampleSpec = {
  height: 340,
  align: "start",
  imports: { ContextMenu: ["ContextMenu", "useContextMenu", "withTrigger"], List: ["Row"] },
  code: (_values, locale) =>
    [
      `const menu = useContextMenu({ title: "${CONTEXT_TEXT[locale].title}", entries });`,
      "",
      `<Row title="${CONTEXT_TEXT[locale].title}" interactive {...withTrigger({}, menu.trigger)} />`,
      "<ContextMenu {...menu.props} />",
    ].join("\n"),
};
