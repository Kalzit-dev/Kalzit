import { attrs, onOff, overPage } from "./options";
import type { ExampleSpec } from "./types";

export const DRAWER_TEXT = {
  en: {
    open: "Show details",
    title: "Request 7f3a",
    rows: [
      ["Service", "checkout"],
      ["Duration", "412 ms"],
      ["Status", "error"],
    ],
  },
  de: {
    open: "Details zeigen",
    title: "Anfrage 7f3a",
    rows: [
      ["Dienst", "checkout"],
      ["Dauer", "412 ms"],
      ["Status", "error"],
    ],
  },
};

/** The drawer comes in over the example's own page, never over the documentation. */
export const spec: ExampleSpec = {
  height: 320,
  options: [overPage(onOff("open", { en: "Open", de: "Offen" }))],
  imports: { Drawer: ["Drawer"] },
  code: (_values, locale) =>
    [
      `<Drawer${attrs({ title: DRAWER_TEXT[locale].title })} open={open} onClose={close}>`,
      "  <dl>…</dl>",
      "</Drawer>",
    ].join("\n"),
};
