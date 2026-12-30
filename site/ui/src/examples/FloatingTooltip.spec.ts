import { onOff, overPage } from "./options";
import type { ExampleSpec } from "./types";

export const FLOATING_TEXT = {
  en: { area: "Move the pointer over this area.", value: "12:40 · 318 requests" },
  de: { area: "Fahr mit dem Zeiger über diese Fläche.", value: "12:40 · 318 Anfragen" },
};

export const spec: ExampleSpec = {
  height: 200,
  align: "stretch",
  options: [overPage(onOff("shown", { en: "Shown", de: "Sichtbar" }))],
  imports: { FloatingTooltip: ["FloatingTooltip"] },
  code: () =>
    [
      '<FloatingTooltip ref={tooltip} className="chart-tooltip"',
      "  anchor={() => (point === null ? null : { x: point.x, y: point.y, gapX: 12, gapY: 12 })}",
      ">",
      "  {value}",
      "</FloatingTooltip>",
    ].join("\n"),
};
