import { attrs, onOff, overPage } from "./options";
import type { ExampleSpec } from "./types";

export const POPOVER_TEXT = {
  en: {
    open: "Refresh",
    title: "Refresh every",
    hint: "The dashboard reads its queries again after this time.",
    every: "Every 30 seconds",
  },
  de: {
    open: "Aktualisieren",
    title: "Aktualisieren alle",
    hint: "Das Dashboard liest seine Abfragen nach dieser Zeit neu.",
    every: "Alle 30 Sekunden",
  },
};

export const spec: ExampleSpec = {
  height: 240,
  align: "start",
  options: [
    overPage(onOff("open", { en: "Open", de: "Offen" })),
    {
      id: "align",
      cases: false,
      label: { en: "Align", de: "Ausrichtung" },
      values: [{ value: "start" }, { value: "end" }],
      default: "start",
    },
  ],
  imports: { Popover: ["Popover"] },
  code: (values, locale) =>
    [
      `<Button ref={button} aria-expanded={open} aria-controls="refresh" onClick={toggle}>${POPOVER_TEXT[locale].open}</Button>`,
      `<Popover id="refresh" open={open} onClose={close} anchorRef={button}${attrs({ title: POPOVER_TEXT[locale].title, align: values.align === "start" ? "start" : null })}>`,
      "  …",
      "</Popover>",
    ].join("\n"),
};
