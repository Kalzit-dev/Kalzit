import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const FILTER_CHIP_TEXT = {
  en: {
    label: "Filters",
    add: "Add filter",
    remove: (filter: string) => `Remove ${filter}`,
    popup: "Edit filter",
    hint: "Here the filter is changed.",
  },
  de: {
    label: "Filter",
    add: "Filter hinzufügen",
    remove: (filter: string) => `${filter} entfernen`,
    popup: "Filter bearbeiten",
    hint: "Hier wird der Filter geändert.",
  },
};

export const spec: ExampleSpec = {
  height: 220,
  align: "start",
  options: [onOff("resting", { en: "Does nothing now", de: "Wirkt gerade nicht" })],
  imports: { FilterChip: ["FilterChips", "FilterChip", "FilterChipPart"] },
  code: (values, locale) => {
    const text = FILTER_CHIP_TEXT[locale];
    return [
      `<FilterChips label="${text.label}" afterLast={addButton}>`,
      `  <FilterChip removeLabel="${text.remove("region = eu")}" onRemove={remove}${values.resting === "on" ? " resting" : ""}>`,
      "    <FilterChipPart open={part === 0} onClick={editField}>region</FilterChipPart>",
      '    <FilterChipPart tone="sign" open={part === 1} onClick={editSign}>=</FilterChipPart>',
      '    <FilterChipPart tone="value" open={part === 2} onClick={editValue}>eu</FilterChipPart>',
      "  </FilterChip>",
      "</FilterChips>",
    ].join("\n");
  },
};
