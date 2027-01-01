import { isRecord } from "../../../api/client";
import type { Language } from "../../../i18n/i18n";
import type { Setting } from "../../admin/api";
import { type Texts, textsFrom } from "./api";
import type { Edit } from "./page";

/**
 * The texts of the sign-in page in both languages (`signin.texts`), next to the settings that hold
 * one text for all (`signin.welcome` and the like). Those are written along, so a version before
 * 0.9.2 still shows a text after going back.
 */
export const TEXT_ROWS = [
  { key: "signin.welcome", field: "welcome", max: 280, rows: 2 },
  { key: "signin.notice", field: "notice", max: 2000, rows: 4 },
  { key: "signin.organization", field: "organization", max: 80, rows: 1 },
  { key: "signin.server_name", field: "serverName", max: 80, rows: 1 },
] as const;
export type TextRow = (typeof TEXT_ROWS)[number];

export const otherLanguage = (language: Language): Language => (language === "de" ? "en" : "de");

/** The texts as the page shows them: a single text changed on its own counts for the default. */
export function textsOf(
  row: TextRow,
  texts: Setting | undefined,
  single: Setting | undefined,
  standard: Language,
): Texts {
  const own = textsFrom(isRecord(texts?.value) ? texts.value[row.field] : undefined);
  const one = typeof single?.value === "string" ? single.value : "";
  if (one.trim() === "" || one === own.de || one === own.en) {
    return own;
  }
  return { de: "", en: "", [standard]: one };
}

/** The change of one text: both languages, and the single text along with them. */
export function textEdits(
  row: TextRow,
  next: Texts,
  texts: Setting,
  single: Setting | undefined,
  standard: Language,
): Edit[] {
  const { [row.field]: _before, ...others } = isRecord(texts.value) ? texts.value : {};
  const empty = next.de === "" && next.en === "";
  const edits: Edit[] = [
    { setting: texts, value: empty ? others : { ...others, [row.field]: next } },
  ];
  if (single !== undefined) {
    const one = next[standard] === "" ? next[otherLanguage(standard)] : next[standard];
    edits.push({ setting: single, value: one });
  }
  return edits;
}
