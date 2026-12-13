import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const SEGMENTED_TEXT = {
  en: { label: "View", list: "List", tiles: "Tiles", map: "Map" },
  de: { label: "Ansicht", list: "Liste", tiles: "Kacheln", map: "Karte" },
};

export const spec: ExampleSpec = {
  height: 100,
  options: [
    {
      id: "size",
      label: { en: "Size", de: "Größe" },
      values: [{ value: "medium" }, { value: "small" }],
      default: "medium",
    },
    onOff("disabled", { en: "Disabled", de: "Deaktiviert" }),
  ],
  imports: { SegmentedControl: ["SegmentedControl"] },
  code: (values, locale) => {
    const text = SEGMENTED_TEXT[locale];
    return [
      "<SegmentedControl",
      `  label="${text.label}"`,
      "  value={view}",
      "  onChange={setView}",
      ...(values.size === "small" ? ['  size="small"'] : []),
      ...(values.disabled === "on" ? ["  disabled"] : []),
      "  options={[",
      `    { value: "list", label: "${text.list}" },`,
      `    { value: "tiles", label: "${text.tiles}" },`,
      `    { value: "map", label: "${text.map}" },`,
      "  ]}",
      "/>",
    ].join("\n");
  },
};
