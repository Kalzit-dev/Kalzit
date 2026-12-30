import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const TABS_TEXT = {
  en: {
    label: "Data source",
    tabs: ["Settings", "Queries", "Alert rules", "Access", "History"],
    panels: [
      "Address, sign-in and limits of the source.",
      "The saved queries that read from this source.",
      "The alert rules that watch data from this source.",
      "The teams and people who may read this source.",
      "Who changed this source, and when.",
    ],
  },
  de: {
    label: "Datenquelle",
    tabs: ["Einstellungen", "Abfragen", "Alert-Regeln", "Zugriff", "Verlauf"],
    panels: [
      "Adresse, Anmeldung und Grenzen der Quelle.",
      "Die gespeicherten Abfragen, die aus dieser Quelle lesen.",
      "Die Alert-Regeln, die Daten aus dieser Quelle beobachten.",
      "Die Teams und Personen, die diese Quelle lesen dürfen.",
      "Wer diese Quelle geändert hat und wann.",
    ],
  },
};

export const spec: ExampleSpec = {
  height: 140,
  align: "stretch",
  options: [
    {
      id: "size",
      label: { en: "Size", de: "Größe" },
      values: [{ value: "medium" }, { value: "small" }],
      default: "medium",
    },
    onOff("count", { en: "Counts", de: "Anzahlen" }, true),
  ],
  imports: { Tabs: ["Tabs", "TabPanel"] },
  code: (values, locale) =>
    [
      `<Tabs${attrs({ label: TABS_TEXT[locale].label, size: values.size === "small" ? "small" : null })} idBase={id} tabs={tabs} value={tab} onChange={setTab} />`,
      "<TabPanel idBase={id} value={tab}>…</TabPanel>",
    ].join("\n"),
};
