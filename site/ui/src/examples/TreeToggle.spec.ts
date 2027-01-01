import type { ExampleSpec } from "./types";

export const TREE_TEXT = {
  en: { open: "Open checkout", close: "Close checkout", rows: ["checkout", "payment", "stock"] },
  de: {
    open: "checkout öffnen",
    close: "checkout schließen",
    rows: ["checkout", "payment", "stock"],
  },
};

export const spec: ExampleSpec = {
  height: 170,
  align: "start",
  imports: { TreeToggle: ["TreeToggle", "TreeLeaf"] },
  code: (_values, locale) => {
    const text = TREE_TEXT[locale];
    return [
      `<TreeToggle open={open} label={open ? "${text.close}" : "${text.open}"} onToggle={toggle} />`,
      "<TreeLeaf />",
    ].join("\n");
  },
};
