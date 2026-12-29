import type { Translate } from "../../../i18n/i18n";
import { problemKind, queryProblem } from "../../dashboards/ui/panelProblems";
import { reasonKey } from "../../datasources/reasons";
import { aiReasonText } from "../reasons";
import type { ChatError } from "./api";

/** The reasons of an error without its details: `params.cause` says what failed (docs/api/ai.md). */
const WITHOUT_DETAILS = new Set([
  "ai.error_withheld",
  "ai.error_withheld_at_line",
  "ai.error_details_left_out",
]);

/** A failed call in the person's language, and the codes behind it where the text leaves them out. */
export interface ToolErrorText {
  text: string;
  codes?: string;
}

/**
 * What a failed tool call says. An error without its details names the failure in the plain words a
 * panel has for the same cause; the codes stand apart as the technical details.
 */
export function toolErrorText(t: Translate, error: ChatError | undefined): ToolErrorText {
  if (error?.reason === undefined) {
    return { text: error?.message ?? t("ai.call.error.generic") };
  }
  const text = aiReasonText(t, {
    reason: error.reason,
    params: error.params,
    fallback: error.message,
  });
  const cause = error.params?.cause;
  if (text === undefined || cause === undefined || !WITHOUT_DETAILS.has(error.reason)) {
    return { text: text ?? error.message };
  }
  const codes = cause === error.code ? cause : `${cause} · ${error.code}`;
  return { text: `${causeText(t, error, cause)} ${text}`, codes };
}

/** The plain sentence of a cause: a reason, with the variable's name after a comma, or a code. */
function causeText(t: Translate, { code, params }: ChatError, cause: string): string {
  const reason = cause === code ? undefined : cause.split(",")[0];
  if (reason?.startsWith("variables.") === true && params?.name !== undefined) {
    // Which variable it was; what failed takes the place of the source's words.
    const detail = queryProblem(t, "", { code, params: { detail: "" } }).plain;
    const named = aiReasonText(t, { reason, params: { ...params, detail } });
    if (named !== undefined && !/\{\w+\}/.test(named)) {
      return named;
    }
  }
  const facts = { code, ...(reason === undefined ? {} : { reason }) };
  const kind = problemKind(facts);
  const general = kind === "other" || kind === "rejected";
  if (general && reason !== undefined && reasonKey(reason) !== undefined) {
    // The panel's sentence of the reason itself, unless it needs what was left out.
    const known = aiReasonText(t, { reason, params });
    if (known !== undefined && !/\{\w+\}/.test(known)) {
      return known;
    }
  }
  if (kind === "other" && code === "validation") {
    return `${t("dashboards.panelError.title")}.`;
  }
  // An empty detail: the general sentence of the kind, never a text with a gap in it.
  return queryProblem(t, "", { ...facts, params: { detail: "" } }).plain;
}
