import type { AllowedText } from "../support/text-rules";

/**
 * Texts the sweep's text rules (support/text-rules.ts) report and that are right as they are,
 * each with its reason. Allowed findings stay in the report, in a list of their own. An entry is
 * as narrow as it can be: a selector or a page, not a word everywhere.
 */
export const ALLOWED_TEXTS: readonly AllowedText[] = [
  {
    rule: "language",
    selector: "[lang]:not(html)",
    reason: "marked as a text in another language, such as the language names of the picker",
  },
  {
    rule: "language",
    pattern: /^Tempo$/,
    reason: "Tempo is the name of a data source, and also a German word of the catalog",
  },
  {
    rule: "language",
    pattern: /^(Auslastung der Lager und die Prognose|Liest Dashboards und Berichte)/,
    reason: "descriptions the seed gives an app and a role, in German on both languages' pages",
  },
  {
    rule: "language",
    pattern: /^total$/,
    page: /^saved analysis/,
    reason: "a column named by the seeded query (SUM(amount) AS total)",
  },
  {
    rule: "language",
    selector: ".ds-kinds__name",
    reason: "the data source's own name; Graphite is also the English name of a theme",
  },
  {
    rule: "language",
    pattern: /^(GET|HEAD|POST|PUT|PATCH|DELETE)$/,
    page: /cors/,
    reason: "HTTP methods",
  },
  {
    rule: "language",
    selector: ".catalog-card .plugins-hint",
    reason: "a plugin's description comes from its catalog, in the language it was written in",
  },
  {
    rule: "language",
    pattern: /^Export$/,
    page: /^handbook/,
    reason: "the article's name, the same word in both languages",
  },
  {
    rule: "language",
    pattern: /^Noch nicht geprüft \/ Not yet enforced$/,
    page: /^handbook/,
    reason: "a term the glossary gives in both languages",
  },
  {
    rule: "raw-code",
    selector: ".admin-row__title[title]",
    reason: "the audit entry's tooltip gives the action's technical name, to search and filter by",
  },
  {
    rule: "raw-code",
    selector: ".explore-schema__body",
    reason: "the schema browser names tables and columns, and its tooltips the query it inserts",
  },
  {
    rule: "placeholder",
    pattern: /^\{z\}$/,
    page: /map/,
    reason: "the address pattern of map tiles is written with {z}/{x}/{y}",
  },
  ...(["raw-key", "placeholder", "bad-value", "raw-code", "server-error"] as const).map((rule) => ({
    rule,
    selector: "#hb-article",
    reason: "a handbook article explains settings, codes, placeholders and values by their names",
  })),
];

/**
 * What the seed calls its things (sweep/pages.ts, sweep/server-admin.ts, support/test.ts): German
 * names on pages of both languages. They are taken out before a text is judged.
 */
export const SEEDED_NAMES: readonly string[] = [
  "Umsatzdaten der Regionen Nord, Ost, Süd und West",
  "Umsatz der Region Nord zu hoch",
  "Umsatz je Region",
  "Stand für die Filialen im Norden",
  "Wochenbericht Vertrieb Nord und Süd",
  "Wandbildschirm Vertrieb",
  "Vertrieb Nord und Süd",
  "Berichte lesen",
  "Bereitschaft Lager",
  "Lager Übersicht",
  "Lagerbestand",
  "Tempo Produktion",
  "Anfragen im Checkout",
  "Aus Dateien",
  "Rita Reader",
  "Lena Lang",
  "Übersicht",
];
