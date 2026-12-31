import { oneOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const LEGEND_TEXT = {
  en: { names: ["Person", "Company"], hide: "Hide or show" },
  de: { names: ["Person", "Firma"], hide: "Aus- oder einblenden" },
};

export const spec: ExampleSpec = {
  height: 100,
  options: [
    oneOf(
      "kind",
      WORDS.kind,
      ["toggle", "hides and shows", "blendet aus und ein"],
      ["select", "selects", "wählt aus"],
      ["plain", "only explains", "erklärt nur"],
    ),
  ],
  imports: { LegendKey: ["LegendKey"] },
  code: (values, locale) => {
    const text = LEGEND_TEXT[locale];
    const extra =
      values.kind === "toggle"
        ? ` shown={shown} title="${text.hide}" onClick={toggle}`
        : values.kind === "select"
          ? " onClick={selectAll}"
          : "";
    return `<LegendKey swatch={<Mark color={1} />} count={12}${extra}>${text.names[0]}</LegendKey>`;
  },
};
