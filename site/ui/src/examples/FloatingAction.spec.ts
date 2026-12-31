import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const FLOATING_TEXT = {
  en: { end: "To the end", ask: "Your question", name: "Question" },
  de: { end: "Zum Ende", ask: "Deine Frage", name: "Frage" },
};

export const spec: ExampleSpec = {
  height: 180,
  options: [onOff("visible", { en: "Visible", de: "Sichtbar" }, true)],
  imports: { FloatingAction: ["FloatingAction"] },
  code: (_values, locale) =>
    `<FloatingAction${attrs({ icon: "arrowDown", label: FLOATING_TEXT[locale].end })} visible={scrolledUp} focusAfter={field} onClick={toTheEnd} />`,
};
