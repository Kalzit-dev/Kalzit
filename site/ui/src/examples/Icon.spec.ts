import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const ICON_SAMPLES = ["dashboards", "explore", "bell", "star", "check", "trash"] as const;

export const spec: ExampleSpec = {
  height: 100,
  options: [
    {
      id: "size",
      label: { en: "Size", de: "Größe" },
      values: [
        { value: "default", label: { en: "16 px", de: "16 px" } },
        { value: "xl", label: { en: "24 px", de: "24 px" } },
      ],
      default: "default",
    },
  ],
  imports: { Icon: ["Icon"] },
  code: (values) =>
    `<Icon name="dashboards"${attrs({ size: values.size === "xl" ? "xl" : null })} />`,
};
