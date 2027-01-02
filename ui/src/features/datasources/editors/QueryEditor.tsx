import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Field, FieldError, FieldHint, Input } from "../../../components/Field";
import { LazyPiece, pieceSource, usePieceSettled } from "../../../components/LazyPiece";
import { type MessageKey, useI18n } from "../../../i18n/i18n";
import { graphSchemaQuery } from "../../graphPatterns/api";
import { schemaQuery } from "../api";
import {
  familyOf,
  type PromQuery,
  parseCypherQuery,
  parsePromQuery,
  parseSqlQuery,
  parseTextQuery,
  type TextLanguage,
} from "../queryKinds";
import { CodeEditor, useCodeEditorSettled } from "./CodeEditor";
import {
  CYPHER_MACROS,
  cypherCompletions,
  PROMQL_MACROS,
  promqlCompletions,
  SQL_MACROS,
  sqlCompletions,
} from "./completion";
import { FileQueryEditor } from "./FileQueryEditor";
import { GraphiteQueryEditor, RedisQueryEditor } from "./GraphiteRedisQueryEditors";
import { GraphModes } from "./GraphModes";
import { GsqlQueryEditor } from "./GsqlQueryEditor";
import { cypherSchemaCompletions } from "./graphCompletion";
import { HttpJsonQueryEditor } from "./HttpJsonQueryEditor";
import { JsonField } from "./JsonField";
import { MongoQueryEditor, type PreviewRun } from "./MongoQueryEditor";
import { SearchQueryEditor } from "./SearchQueryEditor";
import { InfluxQueryEditor, LokiQueryEditor } from "./TimeSeriesQueryEditors";
import { ZabbixQueryEditor } from "./ZabbixQueryEditor";
import "./editors.css";
import "../../dashboards/ui/shared.css";
import { Checkbox } from "../../../components/Checkbox";
import { TextEditorShell } from "./EditorShell";
import { editorHintKeys } from "./editorKeys";
import { useFieldText, useReportUnparsed } from "./unparsedText";

// Jira's query form loads with the Jira texts (area jira).
const JIRA_EDITOR = pieceSource<QueryEditorProps>(() =>
  import("./JiraQueryEditor").then((module) => ({ default: module.JiraQueryEditor })),
);

// The search form of the trace sources loads with the texts of the trace screens.
const TRACE_EDITOR = pieceSource<QueryEditorProps>(() =>
  import("./TraceQueryEditor").then((module) => ({ default: module.TraceQueryEditor })),
);

/** The query forms that load on first use, by the family of the source's kind. */
const LAZY_EDITORS: Partial<Record<string, typeof TRACE_EDITOR>> = {
  jira: JIRA_EDITOR,
  trace: TRACE_EDITOR,
};

/**
 * Whether the query editor of a source of `kind` has its final height, for what stands below it:
 * its text editor and, for the kinds with a form of their own, that form have loaded or failed.
 */
export function useQueryEditorSettled(kind: string | undefined): boolean {
  const text = useCodeEditorSettled();
  const form = usePieceSettled(LAZY_EDITORS[familyOf(kind ?? "") ?? ""] ?? null);
  return text && form;
}

export interface QueryEditorProps {
  orgId: string;
  datasource: { id: string; kind: string };
  query: unknown;
  onChange: (query: unknown) => void;
  onRun?: () => void;
  /** Accessible name of the text field; "Query" by default, "Query A" for a panel target. */
  label?: string;
  /**
   * The time range and variable values the page runs its queries with, read when a stage
   * preview is asked for; without it a preview runs over the last hour.
   */
  previewRun?: (() => PreviewRun) | undefined;
  /**
   * Whether a field holds text that does not parse yet, so it is not in the query: a change from
   * outside (a filter by click) would replace that text, and waits instead.
   */
  onPendingText?: ((pending: boolean) => void) | undefined;
  /**
   * Graph patterns in Explore: a sample value per pattern parameter, sent with the run. Without
   * them (the panel editor) a parameter takes the dashboard variable of the same name.
   */
  samples?: Readonly<Record<string, unknown>> | undefined;
  onSamples?: ((samples: Record<string, unknown>) => void) | undefined;
  /** "Als Suchvorlage speichern" in the pattern builder, where the page can save. */
  onSaveTemplate?: (() => void) | undefined;
}

/** The editor for a data source's query form, chosen by the data source kind. */
export function QueryEditor(props: QueryEditorProps) {
  const { t } = useI18n();
  switch (familyOf(props.datasource.kind)) {
    case "sql":
      return <SqlQueryEditor {...props} />;
    case "promql":
      return <PromqlQueryEditor {...props} />;
    case "influx":
      return <InfluxQueryEditor {...props} />;
    case "logql":
      return <LokiQueryEditor {...props} />;
    case "mongo":
      return <MongoQueryEditor {...props} />;
    case "cypher":
      return <CypherQueryEditor {...props} />;
    case "gsql":
      return <GsqlQueryEditor {...props} />;
    case "aql":
      return <TextLanguageQueryEditor {...props} language="aql" />;
    case "gremlin":
      return <TextLanguageQueryEditor {...props} language="gremlin" />;
    case "sqlpp":
      return <TextLanguageQueryEditor {...props} language="sqlpp" />;
    case "search":
      return <SearchQueryEditor {...props} />;
    case "file":
      return <FileQueryEditor {...props} />;
    case "http":
      return <HttpJsonQueryEditor {...props} />;
    case "graphite":
      return <GraphiteQueryEditor {...props} />;
    case "redis":
      return <RedisQueryEditor {...props} />;
    case "jira":
      return <LazyPiece source={JIRA_EDITOR} props={props} />;
    case "zabbix":
      return <ZabbixQueryEditor {...props} />;
    case "trace":
      return <LazyPiece source={TRACE_EDITOR} props={props} />;
    case "plugin":
      return <JsonQueryEditor {...props} />;
    default:
      return <FieldHint>{t("datasources.editor.unsupported")}</FieldHint>;
  }
}

/**
 * A query edited as one JSON object, sent as written: a plugin kind's (the plugin defines its
 * form). The source checks it and answers `query.invalid_form` for one it does not take.
 */
function JsonQueryEditor({ query, onChange, onRun, label }: QueryEditorProps) {
  const { t } = useI18n();
  const hintId = useId();
  const object = query !== null && typeof query === "object" ? query : {};
  // The text as typed while it still says the same as the query, so the field does not reformat
  // what is being written; a query changed from outside is shown formatted.
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed !== null && sameJson(typed, object) ? typed : JSON.stringify(object, null, 2);
  return (
    <TextEditorShell
      hintId={hintId}
      hint={
        <>
          <span className="keyboard-only">
            {t("datasources.editor.shortcuts", editorHintKeys())}
          </span>{" "}
          {t("datasources.editor.plugin.hint")}
        </>
      }
    >
      <JsonField
        label={label ?? t("datasources.editor.label")}
        field="query"
        value={value}
        rows={6}
        describedBy={hintId}
        validate={(parsed) =>
          parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
            ? null
            : t("datasources.editor.plugin.object")
        }
        onChange={(text) => {
          setTyped(text);
          onChange(text === "" ? {} : (JSON.parse(text) as unknown));
        }}
        onRun={onRun}
      />
    </TextEditorShell>
  );
}

function sameJson(text: string, value: unknown): boolean {
  try {
    return JSON.stringify(JSON.parse(text)) === JSON.stringify(value);
  } catch {
    return false;
  }
}

function useSchema(orgId: string, datasourceId: string) {
  const schema = useQuery(schemaQuery(orgId, datasourceId));
  return { schema: schema.data, failed: schema.isError };
}

function SqlQueryEditor({ orgId, datasource, query, onChange, onRun, label }: QueryEditorProps) {
  const { t } = useI18n();
  const hintId = useId();
  const { schema, failed } = useSchema(orgId, datasource.id);
  const sqlSchema = schema?.kind === "tables" ? schema : undefined;
  const value = parseSqlQuery(query);

  return (
    <TextEditorShell
      hintId={hintId}
      hint={
        <>
          <span className="keyboard-only">
            {t("datasources.editor.shortcuts", editorHintKeys())}
          </span>{" "}
          {t("datasources.editor.sqlHint")}
          {failed ? ` ${t("datasources.editor.schemaFailed")}` : ""}
        </>
      }
      macros={{
        macros: SQL_MACROS.map((m) => ({ name: m.detail, help: m.help })),
        lead: "datasources.editor.macrosLead",
      }}
    >
      <CodeEditor
        language="sql"
        label={label ?? t("datasources.editor.label")}
        describedBy={hintId}
        value={value.sql}
        onChange={(sql) => onChange({ sql })}
        complete={(text, cursor, explicit) => sqlCompletions(text, cursor, sqlSchema, explicit)}
        {...(onRun === undefined ? {} : { onRun })}
      />
    </TextEditorShell>
  );
}

/**
 * Cypher for Neo4j and Memgraph, completed from the labels, edge types and keys of the source;
 * or a pattern drawn in the builder (GraphModes).
 */
function CypherQueryEditor(props: QueryEditorProps) {
  const value = parseCypherQuery(props.query);
  return (
    <GraphModes
      {...props}
      language="Cypher"
      text={value.cypher}
      textQuery={(cypher) => ({ cypher })}
      drawable
    >
      <CypherTextEditor {...props} />
    </GraphModes>
  );
}

function CypherTextEditor({ orgId, datasource, query, onChange, onRun, label }: QueryEditorProps) {
  const { t } = useI18n();
  const hintId = useId();
  const { schema, failed } = useSchema(orgId, datasource.id);
  const graphSchema = schema?.kind === "graph" ? schema : undefined;
  // The schema per label (board Graph083, frame 17): which edge types and properties fit where.
  const rich = useQuery(graphSchemaQuery(orgId, datasource.id));
  const value = parseCypherQuery(query);

  return (
    <TextEditorShell
      hintId={hintId}
      hint={
        <>
          <span className="keyboard-only">
            {t("datasources.editor.shortcuts", editorHintKeys())}
          </span>{" "}
          {t("datasources.editor.cypherHint")}
          {failed ? ` ${t("datasources.editor.schemaFailed")}` : ""}
        </>
      }
      macros={{ macros: CYPHER_MACROS, lead: "datasources.editor.cypherMacrosLead" }}
    >
      <CodeEditor
        language="cypher"
        label={label ?? t("datasources.editor.label")}
        describedBy={hintId}
        value={value.cypher}
        onChange={(cypher) => onChange({ cypher })}
        complete={(text, cursor, explicit) =>
          cypherSchemaCompletions(text, cursor, rich.data) ??
          cypherCompletions(text, cursor, graphSchema, explicit)
        }
        {...(onRun === undefined ? {} : { onRun })}
      />
    </TextEditorShell>
  );
}

/** The hint under each text language's editor: how values and macros are written. */
const TEXT_LANGUAGE_HINTS = {
  aql: "datasources.editor.aqlHint",
  gremlin: "datasources.editor.gremlinHint",
  sqlpp: "datasources.editor.sqlppHint",
} as const satisfies Record<TextLanguage, MessageKey>;

/**
 * AQL (ArangoDB), Gremlin and SQL++ (Couchbase): one text in the source's language. The server
 * checks it, binds variables and macros as parameters, and refuses anything that writes.
 */
function TextLanguageQueryEditor({
  query,
  onChange,
  onRun,
  label,
  language,
}: QueryEditorProps & { language: TextLanguage }) {
  const { t } = useI18n();
  const hintId = useId();
  return (
    <TextEditorShell
      hintId={hintId}
      hint={
        <>
          <span className="keyboard-only">
            {t("datasources.editor.shortcuts", editorHintKeys())}
          </span>{" "}
          {t(TEXT_LANGUAGE_HINTS[language])}
        </>
      }
    >
      <CodeEditor
        language={language}
        label={label ?? t("datasources.editor.label")}
        describedBy={hintId}
        value={parseTextQuery(language, query)}
        onChange={(text) => onChange({ [language]: text })}
        {...(onRun === undefined ? {} : { onRun })}
      />
    </TextEditorShell>
  );
}

/** Seconds as typed; the query stores milliseconds. */
function stepText(minStepMs: number | undefined): string {
  return minStepMs === undefined ? "" : String(minStepMs / 1000);
}

function PromqlQueryEditor({ orgId, datasource, query, onChange, onRun, label }: QueryEditorProps) {
  const { t } = useI18n();
  const hintId = useId();
  const stepId = useId();
  const instantId = useId();
  const { schema, failed } = useSchema(orgId, datasource.id);
  const promSchema = schema?.kind === "metrics" ? schema : undefined;
  const value = parsePromQuery(query);
  const [step, setStep] = useFieldText("minStep", stepText(value.minStepMs));
  const stepValid = step.trim() === "" || /^\d+(\.\d+)?$/.test(step.trim());
  useReportUnparsed("minStep", stepValid ? null : step);

  function update(patch: Partial<PromQuery>) {
    const next: PromQuery = { ...value, ...patch };
    // Defaults are left out, so a stored query stays as small as the user wrote it.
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
          {t("datasources.editor.promHint")}
          {failed ? ` ${t("datasources.editor.schemaFailed")}` : ""}
        </>
      }
      macros={{ macros: PROMQL_MACROS, lead: "datasources.editor.promMacrosLead" }}
      options={
        <div className="query-editor__options">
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
            label={t("datasources.editor.instant")}
          />
        </div>
      }
    >
      <CodeEditor
        language="promql"
        label={label ?? t("datasources.editor.label")}
        describedBy={hintId}
        rows={3}
        value={value.expr}
        onChange={(expr) => update({ expr })}
        complete={(text, cursor, explicit) => promqlCompletions(text, cursor, promSchema, explicit)}
        {...(onRun === undefined ? {} : { onRun })}
      />
    </TextEditorShell>
  );
}
