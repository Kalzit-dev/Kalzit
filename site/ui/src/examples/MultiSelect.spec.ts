import { attrs, oneOf, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const MULTI_TEXT = {
  en: {
    label: "Data sources",
    names: ["Orders", "Metrics", "Social graph"],
    kinds: ["PostgreSQL", "Prometheus", "Neo4j"],
    max: "At most 2 sources.",
    reason: "Not opened for AI",
  },
  de: {
    label: "Datenquellen",
    names: ["Bestellungen", "Metriken", "Soziales Netz"],
    kinds: ["PostgreSQL", "Prometheus", "Neo4j"],
    max: "Höchstens 2 Quellen.",
    reason: "Nicht für KI freigegeben",
  },
};

export const spec: ExampleSpec = {
  height: 340,
  align: "start",
  options: [
    oneOf("appearance", WORDS.look, "field", "inline"),
    onOff("max", { en: "At most two", de: "Höchstens zwei" }),
    onOff("reason", { en: "One not allowed", de: "Eine nicht erlaubt" }),
    onOff("disabled", WORDS.disabled),
  ],
  imports: { MultiSelect: ["MultiSelect"] },
  code: (values, locale) => {
    const text = MULTI_TEXT[locale];
    return `<MultiSelect${attrs({
      label: text.label,
      appearance: values.appearance === "inline" ? "inline" : null,
      disabled: values.disabled === "on",
    })}${values.max === "on" ? ` max={2} maxHint="${text.max}"` : ""} value={chosen} onChange={setChosen} options={sources} />`;
  },
};
