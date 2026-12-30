import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const NOTICE_TEXT = {
  en: {
    info: "This dashboard is managed by files. Changes here are lost at the next apply.",
    warning: "The certificate of this source is not checked.",
    danger: "The query failed: the source answered with an error.",
    action: "Show details",
  },
  de: {
    info: "Dieses Dashboard wird aus Dateien verwaltet. Änderungen hier gehen beim nächsten Anwenden verloren.",
    warning: "Das Zertifikat dieser Quelle wird nicht geprüft.",
    danger: "Die Abfrage ist fehlgeschlagen: Die Quelle hat mit einem Fehler geantwortet.",
    action: "Details zeigen",
  },
};

export type NoticeKey = "info" | "warning" | "danger";

export const spec: ExampleSpec = {
  height: 120,
  align: "stretch",
  options: [
    {
      id: "tone",
      label: { en: "Tone", de: "Ton" },
      values: [{ value: "info" }, { value: "warning" }, { value: "danger" }],
      default: "info",
    },
    onOff("actions", { en: "Action", de: "Aktion" }),
  ],
  imports: { Notice: ["Notice"] },
  code: (values, locale) => {
    const text = NOTICE_TEXT[locale];
    const tone = (values.tone ?? "info") as NoticeKey;
    const actions = values.actions === "on" ? ` actions={<Button>${text.action}</Button>}` : "";
    return [
      `<Notice${attrs({ tone: tone === "info" ? null : tone })}${actions}>`,
      `  ${text[tone]}`,
      "</Notice>",
    ].join("\n");
  },
};
