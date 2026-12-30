import { attrs, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const ACTION_TILE_TEXT = {
  en: { table: "Table", bars: "Bar chart", gauge: "Gauge" },
  de: { table: "Tabelle", bars: "Balkendiagramm", gauge: "Messuhr" },
};

export const spec: ExampleSpec = {
  height: 140,
  options: [onOff("disabled", WORDS.disabled)],
  imports: { ActionTile: ["ActionTile"] },
  code: (values, locale) => {
    const text = ACTION_TILE_TEXT[locale];
    const disabled = values.disabled === "on";
    return [
      `<ActionTile${attrs({ icon: "table", label: text.table })} onClick={addTable} />`,
      `<ActionTile${attrs({ icon: "barChart", label: text.bars })} onClick={addBars} />`,
      `<ActionTile${attrs({ icon: "gauge", label: text.gauge, disabled })} onClick={addGauge} />`,
    ].join("\n");
  },
};
