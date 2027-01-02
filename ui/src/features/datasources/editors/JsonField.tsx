import { createContext, useContext, useEffect, useId, useState } from "react";
import { FieldError } from "../../../components/Field";
import { useI18n } from "../../../i18n/i18n";
import { CodeEditor } from "./CodeEditor";
import type { CompletionResult } from "./completion";
import { useReportUnparsed, useRestoredText } from "./unparsedText";
import "../../../documents/documents.css";

/**
 * Where fields say that they hold text that does not parse yet, by their id. The query editor
 * collects it, so nothing from outside (a filter by click) replaces text still being typed.
 */
export const PendingTextContext = createContext<(id: string, pending: boolean) => void>(
  () => undefined,
);

export interface JsonFieldProps {
  /** Accessible name of the editor. */
  label: string;
  /** Its place in the query, under which text that does not parse yet is kept (unparsedText.tsx). */
  field: string;
  /** The Extended JSON text as the query holds it. */
  value: string;
  /** Called with text that parses and passes `validate`; with "" when an optional field is emptied. */
  onChange: (text: string) => void;
  /** An error text for parsed JSON that does not fit, or null. */
  validate?: (value: unknown) => string | null;
  /** Empty text is allowed and means "not set". */
  optional?: boolean;
  complete?: (text: string, cursor: number, explicit: boolean) => CompletionResult | null;
  onRun?: (() => void) | undefined;
  rows?: number;
  /** Ids of hints that describe the field. */
  describedBy?: string;
}

/**
 * One Extended JSON value edited as text. The text itself goes into the query, so key order stays
 * as written; it is parsed only to check it. Every keystroke is kept in the field; only text that
 * parses and passes `validate` reaches the query, and until it does the field says why and the
 * query keeps its last valid text. A value changed from outside (a filter added by click)
 * replaces the text.
 */
export function JsonField({
  label,
  field,
  value,
  onChange,
  validate,
  optional = false,
  complete,
  onRun,
  rows = 4,
  describedBy,
}: JsonFieldProps) {
  const { t } = useI18n();
  const errorId = useId();
  /** Why the query cannot take `next`, or null. */
  function problemOf(next: string): string | null {
    if (next.trim() === "") {
      return optional ? null : t("documents.pipeline.empty");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(next);
    } catch (problem) {
      return t("documents.pipeline.invalidJson", {
        detail: problem instanceof Error ? problem.message : String(problem),
      });
    }
    return validate?.(parsed) ?? null;
  }

  const restored = useRestoredText(field);
  // Kept text that parses is the query's own business: only text with a problem comes back.
  const [start] = useState(() => {
    const problem = restored === undefined ? null : problemOf(restored);
    return restored === undefined || problem === null
      ? { text: value, problem: null }
      : { text: restored, problem };
  });
  const [text, setText] = useState(start.text);
  const [synced, setSynced] = useState(value);
  const [error, setError] = useState<string | null>(start.problem);
  const reportPending = useContext(PendingTextContext);
  const pending = error !== null;
  useEffect(() => {
    reportPending(errorId, pending);
  }, [reportPending, errorId, pending]);
  useEffect(() => () => reportPending(errorId, false), [reportPending, errorId]);
  useReportUnparsed(field, pending ? text : null);
  if (value !== synced) {
    setSynced(value);
    setText(value);
    setError(null);
  }

  function change(next: string) {
    setText(next);
    const problem = problemOf(next);
    setError(problem);
    if (problem === null) {
      const taken = next.trim() === "" ? "" : next;
      setSynced(taken);
      onChange(taken);
    }
  }

  const described = [describedBy, error === null ? undefined : errorId]
    .filter((id) => id !== undefined)
    .join(" ");
  return (
    <div className="json-field">
      <CodeEditor
        language="json"
        label={label}
        value={text}
        onChange={change}
        rows={rows}
        {...(described === "" ? {} : { describedBy: described })}
        {...(complete === undefined ? {} : { complete })}
        {...(onRun === undefined ? {} : { onRun })}
      />
      {error === null ? null : (
        <FieldError id={errorId} announce={false}>
          {error} {t("documents.pipeline.lastValid")}
        </FieldError>
      )}
    </div>
  );
}
