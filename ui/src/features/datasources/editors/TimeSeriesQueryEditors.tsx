import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { Field, FieldError, Input } from "../../../components/Field";
import { useI18n } from "../../../i18n/i18n";
import { schemaQuery } from "../api";
import {
  INFLUX_LANGUAGES,
  type InfluxLanguage,
  influxQuery,
  type LokiQuery,
  parseInfluxQuery,
  parseLokiQuery,
} from "../queryKinds";
import { CodeEditor } from "./CodeEditor";
import {
  FLUX_MACROS,
  fluxCompletions,
  INFLUXQL_MACROS,
  LOGQL_MACROS,
  logqlCompletions,
  SQL_MACROS,
  sqlCompletions,
} from "./completion";
import type { QueryEditorProps } from "./QueryEditor";
import "./editors.css";
import "../../dashboards/ui/shared.css";
import { Checkbox } from "../../../components/Checkbox";
import { Select } from "../../../components/Select";
import { TextEditorShell, useInFrame } from "./EditorShell";
import { editorHintKeys } from "./editorKeys";
import { useFieldText, useReportUnparsed } from "./unparsedText";

/**
 * InfluxDB: one language per query. Flux answers on 1.8 and 2.x, InfluxQL everywhere, SQL on 3.x;
 * the server says so when the source's version does not take the chosen one.
 */
export function InfluxQueryEditor({
  orgId,
  datasource,
  query,
  onChange,
  onRun,
  label,
}: QueryEditorProps) {
  const { t } = useI18n();
  const hintId = useId();
  const languageId = useId();
  const schema = useQuery(schemaQuery(orgId, datasource.id));
  const tables = schema.data?.kind === "tables" ? schema.data : undefined;
  const { language, text } = parseInfluxQuery(query);
  const flux = language === "flux";
  const framed = useInFrame();
  const languages = INFLUX_LANGUAGES.map((l) => (
    <option key={l} value={l}>
      {t(`datasources.editor.influx.${l}`)}
    </option>
  ));

  return (
    <TextEditorShell
      hintId={hintId}
      hint={
        <>
          <span className="keyboard-only">
            {t("datasources.editor.shortcuts", editorHintKeys())}
          </span>{" "}
          {t(`datasources.editor.influx.${language}Hint`)}
          {schema.isError ? ` ${t("datasources.editor.schemaFailed")}` : ""}
        </>
      }
      macros={
        language === "flux"
          ? { macros: FLUX_MACROS, lead: "datasources.editor.promMacrosLead" }
          : language === "influxql"
            ? { macros: INFLUXQL_MACROS, lead: "datasources.editor.promMacrosLead" }
            : {
                macros: SQL_MACROS.map((m) => ({ name: m.detail, help: m.help })),
                lead: "datasources.editor.macrosLead",
              }
      }
      head={
        framed ? (
          <Select
            value={language}
            aria-label={t("datasources.editor.influx.language")}
            onChange={(next) => onChange(influxQuery(next as InfluxLanguage, text))}
          >
            {languages}
          </Select>
        ) : (
          <div className="query-editor__options">
            <Field id={languageId} label={t("datasources.editor.influx.language")}>
              <Select
                className="query-editor__fill"
                value={language}
                onChange={(next) => onChange(influxQuery(next as InfluxLanguage, text))}
              >
                {languages}
              </Select>
            </Field>
          </div>
        )
      }
    >
      <CodeEditor
        // A new editor per language, so highlighting and completion follow the choice.
        key={language}
        language={flux ? "flux" : "sql"}
        label={label ?? t("datasources.editor.label")}
        describedBy={hintId}
        rows={flux ? 6 : 4}
        value={text}
        onChange={(next) => onChange(influxQuery(language, next))}
        complete={(value, cursor, explicit) =>
          flux
            ? fluxCompletions(value, cursor, tables, explicit)
            : sqlCompletions(value, cursor, tables, explicit)
        }
        {...(onRun === undefined ? {} : { onRun })}
      />
    </TextEditorShell>
  );
}

/** Seconds as typed; the query stores milliseconds. */
function stepText(minStepMs: number | undefined): string {
  return minStepMs === undefined ? "" : String(minStepMs / 1000);
}

/** Lines a log query may ask for: 1,000 when not set, at most 5,000 (board Logs.dc.html). */
export const MAX_LOG_LINES = 5_000;

function lineLimit(text: string): number | null {
  const trimmed = text.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return null;
  }
  const lines = Number(trimmed);
  return lines <= MAX_LOG_LINES ? lines : null;
}

/**
 * Loki: LogQL, completed from the source's labels and their values. Log queries answer one
 * document per line; metric queries a time series.
 */
export function LokiQueryEditor({
  orgId,
  datasource,
  query,
  onChange,
  onRun,
  label,
}: QueryEditorProps) {
  const { t } = useI18n();
  const hintId = useId();
  const limitId = useId();
  const directionId = useId();
  const stepId = useId();
  const instantId = useId();
  const schema = useQuery(schemaQuery(orgId, datasource.id));
  const labels = schema.data?.kind === "labels" ? schema.data : undefined;
  const value = parseLokiQuery(query);
  const [limit, setLimit] = useFieldText(
    "limit",
    value.limit === undefined ? "" : String(value.limit),
  );
  const [step, setStep] = useFieldText("minStep", stepText(value.minStepMs));
  const limitValid = limit.trim() === "" || lineLimit(limit) !== null;
  const stepValid = step.trim() === "" || /^\d+(\.\d+)?$/.test(step.trim());
  useReportUnparsed("limit", limitValid ? null : limit);
  useReportUnparsed("minStep", stepValid ? null : step);

  function update(patch: Partial<LokiQuery>) {
    const next: LokiQuery = { ...value, ...patch };
    // Defaults are left out, so a stored query stays as small as the user wrote it.
    if (next.limit === undefined || next.limit <= 0) {
      delete next.limit;
    }
    if (next.direction !== "forward") {
      delete next.direction;
    }
    if (next.instant !== true) {
      delete next.instant;
    }
    if (next.minStepMs === undefined || next.minStepMs <= 0) {
      delete next.minStepMs;
    }
    onChange(next);
  }

  return (
    <TextEditorShell
      hintId={hintId}
      hint={
        <>
          <span className="keyboard-only">
            {t("datasources.editor.shortcuts", editorHintKeys())}
          </span>{" "}
          {t("datasources.editor.loki.hint")}
          {schema.isError ? ` ${t("datasources.editor.schemaFailed")}` : ""}
        </>
      }
      macros={{ macros: LOGQL_MACROS, lead: "datasources.editor.promMacrosLead" }}
      options={
        <div className="query-editor__options">
          <Field
            id={limitId}
            label={t("datasources.editor.loki.limit")}
            className="query-editor__step"
          >
            <Input
              inputMode="numeric"
              value={limit}
              aria-invalid={limitValid ? undefined : true}
              aria-describedby={limitValid ? undefined : `${limitId}-error`}
              onChange={(event) => {
                const text = event.currentTarget.value;
                setLimit(text);
                if (text.trim() === "") {
                  update({ limit: 0 });
                } else {
                  const lines = lineLimit(text);
                  if (lines !== null) {
                    update({ limit: lines });
                  }
                }
              }}
            />
            {limitValid ? null : (
              <FieldError id={`${limitId}-error`} announce={false}>
                {t("datasources.editor.loki.limitInvalid")}
              </FieldError>
            )}
          </Field>
          <Field id={directionId} label={t("datasources.editor.loki.direction")}>
            <Select
              className="query-editor__fill"
              value={value.direction ?? "backward"}
              onChange={(next) => update({ direction: next as "backward" | "forward" })}
            >
              <option value="backward">{t("datasources.editor.loki.backward")}</option>
              <option value="forward">{t("datasources.editor.loki.forward")}</option>
            </Select>
          </Field>
          <Field id={stepId} label={t("datasources.editor.minStep")} className="query-editor__step">
            <Input
              inputMode="decimal"
              value={step}
              aria-invalid={stepValid ? undefined : true}
              aria-describedby={stepValid ? undefined : `${stepId}-error`}
              onChange={(event) => {
                const text = event.currentTarget.value;
                setStep(text);
                if (text.trim() === "") {
                  update({ minStepMs: 0 });
                } else if (/^\d+(\.\d+)?$/.test(text.trim())) {
                  update({ minStepMs: Math.round(Number(text) * 1000) });
                }
              }}
            />
            {stepValid ? null : (
              <FieldError id={`${stepId}-error`} announce={false}>
                {t("datasources.editor.minStepInvalid")}
              </FieldError>
            )}
          </Field>
          <Checkbox
            id={instantId}
            checked={value.instant === true}
            onChange={(event) => update({ instant: event.currentTarget.checked })}
            label={t("datasources.editor.loki.instant")}
          />
        </div>
      }
    >
      <CodeEditor
        language="logql"
        label={label ?? t("datasources.editor.label")}
        describedBy={hintId}
        rows={3}
        value={value.logql}
        onChange={(logql) => update({ logql })}
        complete={(text, cursor, explicit) => logqlCompletions(text, cursor, labels, explicit)}
        {...(onRun === undefined ? {} : { onRun })}
      />
    </TextEditorShell>
  );
}
