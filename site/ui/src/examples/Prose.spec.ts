import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const PROSE_TEXT = {
  en: [
    "Two services had **more errors** than usual in the last hour:",
    "- `checkout`: 214 errors, most of them timeouts",
    "- `payment`: 38 errors",
    "The rise begins at 14:05, right after a release.",
  ],
  de: [
    "Zwei Dienste hatten in der letzten Stunde **mehr Fehler** als sonst:",
    "- `checkout`: 214 Fehler, die meisten Zeitüberschreitungen",
    "- `payment`: 38 Fehler",
    "Der Anstieg beginnt um 14:05, gleich nach einem Release.",
  ],
};

/** The lines as Markdown: a blank line around the list. */
export function proseMarkdown(lines: readonly string[]): string {
  const [first, second, third, last] = lines;
  return `${first}\n\n${second}\n${third}\n\n${last}`;
}

export const spec: ExampleSpec = {
  height: 200,
  align: "stretch",
  options: [
    onOff("streaming", { en: "Still arriving", de: "Kommt noch an" }),
    onOff("muted", { en: "Muted", de: "Leiser" }),
  ],
  imports: { Prose: ["Prose"] },
  code: (values) =>
    `<Prose text={answer}${values.streaming === "on" ? " streaming" : ""}${values.muted === "on" ? " muted" : ""} />`,
};
