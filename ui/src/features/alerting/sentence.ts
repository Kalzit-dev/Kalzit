import type { Translate } from "../../i18n/i18n";
import { fillText } from "../../lib/sentence";
import { type Condition, isRange, type Reduce } from "./api";
import { durationText, formatNumber, measureText } from "./ruleModel";

/**
 * A rule as sentences (board Redesign089, frames 10 to 12): "Feuert, wenn der Mittelwert je Serie
 * größer als 400 ist und das 5 Minuten anhält." and "Geprüft alle 30 Sekunden über einen Zeitraum
 * von 10 Minuten aus Sales (SQLite); gemeldet wird sofort." The sentences and their parts are
 * texts of the catalog, each language with its own word order; `fill` (lib/sentence.tsx) sets the
 * parts of `RULE_SENTENCE_STRONG` and `CHECK_SENTENCE_STRONG` apart.
 */

/** The parts the first sentence sets in bold. */
export const RULE_SENTENCE_STRONG = ["what", "condition", "for"] as const;
/** The parts the second sentence sets in bold. */
export const CHECK_SENTENCE_STRONG = ["interval", "range", "source", "notify"] as const;

/** What the rule looks at, with its article: "der Mittelwert je Serie", "die Anzahl der Dokumente". */
export function whatText(t: Translate, reduce: Reduce, language: string): string {
  if (reduce.shape === "frame") {
    return t("alerting.sentence.frame", { fn: t(`alerting.sentence.fn.${reduce.function}`) });
  }
  if (reduce.shape === "documents") {
    return reduce.mode === "count"
      ? t("alerting.sentence.documentsCount")
      : t("alerting.sentence.field", {
          fn: t(`alerting.sentence.fn.${reduce.function}`),
          path: reduce.path,
        });
  }
  return t("alerting.sentence.graph", { measure: measureText(t, reduce, language) });
}

/** The condition in words: "größer als 400", "außerhalb von 10 bis 20". */
export function conditionWords(t: Translate, condition: Condition, language: string): string {
  if (isRange(condition)) {
    return t(`alerting.sentence.op.${condition.op}`, {
      low: formatNumber(condition.low, language),
      high: formatNumber(condition.high, language),
    });
  }
  return t(`alerting.sentence.op.${condition.op}`, {
    value: formatNumber(condition.value, language),
  });
}

export interface RuleSentenceInput {
  reduce: Reduce;
  condition: Condition;
  /** How long the condition must hold before the rule fires; 0 fires at once. */
  forSecs: number;
}

/** The template of the first sentence (with or without a duration) and its values. */
export function ruleSentenceParts(
  t: Translate,
  language: string,
  input: RuleSentenceInput,
): { template: string; values: Record<string, string> } {
  return {
    template: t(input.forSecs === 0 ? "alerting.sentence.fires" : "alerting.sentence.firesFor"),
    values: {
      what: whatText(t, input.reduce, language),
      condition: conditionWords(t, input.condition, language),
      for: durationText(t, input.forSecs),
    },
  };
}

export function ruleSentence(t: Translate, language: string, input: RuleSentenceInput): string {
  const { template, values } = ruleSentenceParts(t, language, input);
  return fillText(template, values);
}

export interface CheckSentenceInput {
  intervalSecs: number;
  /** How far back each check reads. */
  rangeSecs: number;
  /** The data source's name. */
  source: string;
  forSecs: number;
}

/** The second sentence: how often and over what it is checked, and when it notifies. */
export function checkSentenceParts(
  t: Translate,
  input: CheckSentenceInput,
): { template: string; values: Record<string, string> } {
  return {
    template: t("alerting.sentence.check"),
    values: {
      interval: durationText(t, input.intervalSecs),
      range: durationText(t, input.rangeSecs),
      source: input.source,
      notify:
        input.forSecs === 0
          ? t("alerting.sentence.notifyNow")
          : t("alerting.sentence.notifyAfter", { for: durationText(t, input.forSecs) }),
    },
  };
}

export function checkSentence(t: Translate, input: CheckSentenceInput): string {
  const { template, values } = checkSentenceParts(t, input);
  return fillText(template, values);
}

/** What the rule looks at in the list, without an article: "Mittelwert je Serie". */
function listWhat(t: Translate, reduce: Reduce, language: string): string {
  if (reduce.shape === "frame") {
    return t("alerting.list.frame", { fn: t(`alerting.list.fn.${reduce.function}`) });
  }
  if (reduce.shape === "documents") {
    return reduce.mode === "count"
      ? t("alerting.list.documentsCount")
      : t("alerting.list.field", {
          fn: t(`alerting.list.fn.${reduce.function}`),
          path: reduce.path,
        });
  }
  return measureText(t, reduce, language);
}

/**
 * A rule as the short sentence under its name in the list (board Redesign089, frame 10):
 * "Mittelwert je Serie größer als 400, 5 Minuten lang". The source follows it in the row.
 */
export function listSentence(t: Translate, language: string, input: RuleSentenceInput): string {
  const values = {
    what: listWhat(t, input.reduce, language),
    condition: conditionWords(t, input.condition, language),
    for: durationText(t, input.forSecs),
  };
  return fillText(t(input.forSecs === 0 ? "alerting.list.rule" : "alerting.list.ruleFor"), values);
}
