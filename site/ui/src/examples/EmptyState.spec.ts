import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const EMPTY_TEXT = {
  en: {
    title: "No dashboards yet",
    text: "A dashboard holds panels that show your data. Start with an empty one or import one.",
    action: "New dashboard",
  },
  de: {
    title: "Noch keine Dashboards",
    text: "Ein Dashboard hält Panels, die deine Daten zeigen. Beginne mit einem leeren oder importiere eins.",
    action: "Neues Dashboard",
  },
};

export const spec: ExampleSpec = {
  height: 220,
  options: [onOff("action", { en: "Action", de: "Aktion" }, true)],
  imports: { EmptyState: ["EmptyState"] },
  code: (values, locale) => {
    const text = EMPTY_TEXT[locale];
    return [
      `<EmptyState icon="dashboards"${attrs({ title: text.title })}`,
      values.action === "on"
        ? `  action={{ label: "${text.action}", icon: "plus", onClick: create }}`
        : null,
      ">",
      `  ${text.text}`,
      "</EmptyState>",
    ]
      .filter((line) => line !== null)
      .join("\n");
  },
};
