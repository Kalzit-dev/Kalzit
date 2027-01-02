import { oneOf } from "./options";
import type { ExampleSpec } from "./types";

export const FIT_TEXT = {
  en: {
    label: "Favorites",
    all: "All dashboards",
    rows: [
      { name: "Daily business", place: "Sales" },
      { name: "Supply chain", place: "Logistics" },
      { name: "Stock", place: "Logistics" },
      { name: "Checkout traces", place: "Technology" },
      { name: "Returns", place: "Sales" },
      { name: "Delivery times", place: "Logistics" },
    ],
  },
  de: {
    label: "Favoriten",
    all: "Alle Dashboards",
    rows: [
      { name: "Tagesgeschäft", place: "Vertrieb" },
      { name: "Lieferkette", place: "Logistik" },
      { name: "Lagerbestand", place: "Logistik" },
      { name: "Checkout-Spuren", place: "Technik" },
      { name: "Retouren", place: "Vertrieb" },
      { name: "Lieferzeiten", place: "Logistik" },
    ],
  },
};

/** The height of the place the list fills. */
export const ROOM = { medium: "11rem", large: "17rem" } as const;

export const spec: ExampleSpec = {
  height: 320,
  align: "stretch",
  options: [
    oneOf(
      "room",
      { en: "Height of its place", de: "Höhe des Platzes" },
      ["medium", "medium", "mittel"],
      ["large", "large", "groß"],
    ),
  ],
  imports: { FitList: ["FitList"], List: ["Row"] },
  code: (_values, locale) => {
    const text = FIT_TEXT[locale];
    return [
      `<FitList label="${text.label}" link={toDashboards} linkLabel="${text.all}">`,
      `  <Row title="${text.rows[0]?.name}" detail="${text.rows[0]?.place}" />`,
      "  …",
      "</FitList>",
    ].join("\n");
  },
};
