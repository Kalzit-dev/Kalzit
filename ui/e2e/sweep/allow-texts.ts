import type { AllowedText } from "../support/text-rules";

/**
 * Texts the sweep's text rules (support/text-rules.ts) report and that are right as they are,
 * each with its reason. Allowed findings stay in the report, in a list of their own. An entry is
 * as narrow as it can be: a selector or a page, not a word everywhere.
 */
export const ALLOWED_TEXTS: readonly AllowedText[] = [
  {
    rule: "language",
    selector: "[lang]:not(html)",
    reason: "marked as a text in another language, such as the language names of the picker",
  },
];
