import { attrs, oneOf, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const CODE_TEXT = {
  en: { caption: "Query", copy: "Copy query" },
  de: { caption: "Abfrage", copy: "Abfrage kopieren" },
};

export const CODE = [
  "SELECT service, count(*) AS errors",
  "FROM requests",
  "WHERE status >= 500 AND started_at >= now() - interval '1 hour'",
  "GROUP BY service",
  "ORDER BY errors DESC",
  "LIMIT 10",
].join("\n");

export const spec: ExampleSpec = {
  height: 230,
  align: "stretch",
  options: [
    oneOf(
      "rest",
      { en: "Length", de: "Länge" },
      ["whole", "whole", "ganz"],
      ["button", "three lines, then a button", "drei Zeilen, dann ein Button"],
      ["scroll", "three lines, then scrolling", "drei Zeilen, dann scrollen"],
    ),
    onOff("wrap", { en: "Long lines wrap", de: "Lange Zeilen umbrechen" }, true),
  ],
  imports: { CodeBlock: ["CodeBlock"] },
  code: (values, locale) => {
    const text = CODE_TEXT[locale];
    return `<CodeBlock${attrs({ language: "SQL", caption: text.caption, copyLabel: text.copy })}${
      values.rest === "whole" ? "" : " maxLines={3}"
    }${values.rest === "scroll" ? ' rest="scroll"' : ""}${
      values.wrap === "off" ? " wrap={false}" : ""
    } code={query} />`;
  },
};
