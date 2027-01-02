import type { ReactNode } from "react";
import { Button } from "../../../components/Button";
import { CodeBlock } from "../../../components/CodeBlock";
import { Disclosure } from "../../../components/Disclosure";
import { type Fact, FactList } from "../../../components/FactList";
import { Step as StepLine, StepList, type StepStatus } from "../../../components/StepList";
import { useI18n } from "../../../i18n/i18n";
import { formatValue } from "../../../panels/frame";
import { useResultWords } from "./AnswerResult";
import type { ChatError, ChatProvider, ToolCall, Usage } from "./api";
import { queryResultOf } from "./result";
import { toolErrorText } from "./toolError";
import { type lastQuery, queryText, type Step, shownRecord, toolLabelKey } from "./turn";
import { useWhen } from "./when";
import "./ask.css";

/** The language of a query, for the head of its block. */
const LANGUAGES: Readonly<Record<string, string>> = {
  sql: "SQL",
  expr: "PromQL",
  cypher: "Cypher",
  gsql: "GSQL",
  lucene: "Lucene",
  aql: "AQL",
  gremlin: "Gremlin",
  sqlpp: "SQL++",
};

export function queryLanguage(query: unknown): string | undefined {
  if (query === null || typeof query !== "object") {
    return undefined;
  }
  const key = Object.keys(LANGUAGES).find(
    (name) => typeof (query as Record<string, unknown>)[name] === "string",
  );
  return key === undefined ? "JSON" : LANGUAGES[key];
}

const QUERIES = new Set(["run_query", "run_panel"]);

const callsOf = (steps: readonly Step[]): ToolCall[] =>
  steps.flatMap((step) => (step.kind === "call" ? [step.call] : []));

/** The names a list of sources or dashboards holds. */
function itemNames(items: unknown): string[] {
  return (Array.isArray(items) ? items : []).flatMap((item: unknown) => {
    const { name, title } = (item ?? {}) as Record<string, unknown>;
    return typeof name === "string" ? [name] : typeof title === "string" ? [title] : [];
  });
}

/** Why a call or an answer failed; the codes of a cause named in plain words stand below. */
export function ErrorText({ error }: { error: ChatError | undefined }) {
  const { t } = useI18n();
  const { text, codes } = toolErrorText(t, error);
  return (
    <>
      <p>{text}</p>
      {codes === undefined ? null : (
        <p className="ask-quiet">
          {t("dashboards.panelError.details")}: <code>{codes}</code>
        </p>
      )}
    </>
  );
}

function statusOf(call: ToolCall, running: boolean): StepStatus {
  const status = call.record?.status;
  return status === "ok" ? "done" : status === "error" ? "failed" : running ? "running" : "stopped";
}

/** What a step is called, in words. */
export function useStepTitle(): (call: ToolCall) => string {
  const { t } = useI18n();
  return (call) => {
    const key = toolLabelKey(call.name);
    return key === undefined
      ? t("ai.chat.tool.unknown", { name: call.name })
      : t(key, { title: call.record?.dashboard?.panelTitle ?? "" });
  };
}

/**
 * One thing the assistant did. Every call is listed; a query that is not the one of the answer
 * shows its text here, so nothing that ran stays out of sight.
 */
function CallStep({
  call,
  running,
  main,
}: {
  call: ToolCall;
  running: boolean;
  /** The query of the answer, whose text stands below in a block of its own. */
  main: boolean;
}) {
  const { t, dateLocale } = useI18n();
  const title = useStepTitle();
  const words = useResultWords();
  const { record } = call;
  const number = (value: number) => formatValue("number", value, dateLocale);
  const results = record?.results ?? [];
  const names = itemNames(record?.items);
  const query = record?.query ?? (call.name === "run_query" ? call.arguments.query : undefined);
  const facts = [
    record?.datasource?.name ?? record?.dashboard?.title,
    names.length > 0
      ? t(call.name === "find_panels" ? "ai.chat.tool.dashboards" : "ai.chat.tool.sources", {
          count: names.length,
        })
      : undefined,
    results.length > 0 && record?.status === "ok"
      ? results
          .flatMap((result) => queryResultOf(result.data) ?? [])
          .map((result) => words(result))
          .join(", ") || undefined
      : undefined,
    record?.durationMs === undefined ? undefined : `${number(record.durationMs)} ms`,
  ].filter((fact) => fact !== undefined && fact !== "");
  const parts: ReactNode[] = [];
  if (record?.status === "error") {
    parts.push(<ErrorText key="error" error={record.error} />);
  }
  for (const result of results) {
    if (result.error !== undefined && record?.status !== "error") {
      parts.push(<ErrorText key={result.refId} error={result.error} />);
    }
  }
  if (record?.withheld === true) {
    parts.push(<p key="withheld">{t("ai.chat.withheld")}</p>);
  }
  if (names.length > 0) {
    parts.push(<p key="names">{names.join(", ")}</p>);
  }
  if (!main && query !== undefined && query !== null) {
    parts.push(<CodeBlock key="query" code={queryText(query)} maxLines={6} />);
  }
  return (
    <StepLine
      status={statusOf(call, running)}
      title={title(call)}
      meta={facts.length === 0 ? undefined : facts.join(" · ")}
    >
      {parts.length === 0 ? undefined : <div className="ask-step">{parts}</div>}
    </StepLine>
  );
}

export interface HowAnsweredProps {
  steps: readonly Step[];
  running: boolean;
  /** Nothing was answered: the line says what happened. */
  failed: boolean;
  /** Its words are being written already. */
  writing: boolean;
  provider: ChatProvider | undefined;
  usage: Usage | undefined;
  /** The query the actions work on, as `lastQuery` found it. */
  last: ReturnType<typeof lastQuery>;
  /** The changed query shows; the first one is back with `first`. */
  changed: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  /** Opens the query's editor; absent where the person may not. */
  onEdit?: (() => void) | undefined;
  /** The editor in place of the query's text. */
  editor?: ReactNode;
}

/**
 * One line under an answer (board Ask091, frame 3): "How this was answered" with the facts that
 * matter, closed until someone asks. Inside: each step, the query with the only Copy, and what it
 * ran with, on which rights, at which model and for how many tokens.
 */
export function HowAnswered({
  steps,
  running,
  failed,
  writing,
  provider,
  usage,
  last,
  changed,
  open,
  onToggle,
  onEdit,
  editor,
}: HowAnsweredProps) {
  const { t, dateLocale } = useI18n();
  const when = useWhen();
  const title = useStepTitle();
  const words = useResultWords();
  const number = (value: number) => formatValue("number", value, dateLocale);
  const calls = callsOf(steps);
  const queries = calls.filter((call) => QUERIES.has(call.name));
  const ran = queries.filter((call) => call.record?.status === "ok");
  const broken = queries.filter((call) => call.record?.status === "error");
  const now = calls.findLast((call) => call.record === undefined);

  if (running) {
    const done = calls.filter((call) => call.record !== undefined).length;
    return (
      <Disclosure
        variant="line"
        status="running"
        summary={
          writing && now === undefined
            ? t("ai.chat.how.writing")
            : now === undefined
              ? t("ai.chat.waiting")
              : title(now)
        }
        meta={done === 0 ? undefined : t("ai.chat.how.stepsDone", { count: done })}
        open={open}
        onToggle={onToggle}
      >
        <div className="ask-how">
          <StepList label={t("ai.chat.how.steps")}>
            {calls.map((call) => (
              <CallStep key={call.id} call={call} running main={false} />
            ))}
            {now === undefined ? (
              <StepLine
                status="running"
                title={writing ? t("ai.chat.how.write") : t("ai.chat.waiting")}
              />
            ) : null}
          </StepList>
        </div>
      </Disclosure>
    );
  }
  if (calls.length === 0 && provider === undefined) {
    return null;
  }

  const shown = last === undefined ? undefined : last.record;
  const records = ran.map((call) => (call === last?.call ? shown : shownRecord(call)));
  const results = records.flatMap((record) => record?.results ?? []);
  const source = last?.datasource.name ?? ran[0]?.record?.datasource?.name;
  const dashboard = ran.find((call) => call.record?.dashboard !== undefined)?.record?.dashboard;
  const sized = queryResultOf(shown?.results?.[0]?.data ?? results[0]?.data);
  const excluded = results.reduce((sum, result) => sum + result.excludedValues, 0);
  const cut = results.find((result) => result.truncated);
  const ms = shown?.durationMs ?? ran.at(-1)?.record?.durationMs;
  const facts = [
    dashboard === undefined ? source : t("ai.chat.how.dashboard", { title: dashboard.title }),
    ran.length === 0
      ? undefined
      : changed
        ? t("ai.chat.how.changed")
        : dashboard !== undefined
          ? t(ran.length === 1 ? "ai.chat.how.panelsOne" : "ai.chat.how.panelsMany", {
              count: ran.length,
            })
          : t(ran.length === 1 ? "ai.chat.queriesOne" : "ai.chat.queriesMany", {
              count: ran.length,
            }),
    sized === undefined ? undefined : words(sized),
    ms === undefined ? undefined : `${number(ms)} ms`,
    broken.length > 0 && ran.length > 0
      ? t("ai.chat.how.corrected", { count: broken.length })
      : undefined,
    excluded > 0 ? t("ai.chat.how.excluded", { count: number(excluded) }) : undefined,
  ].filter((fact) => fact !== undefined);

  const rights: Fact[] = [{ term: t("ai.chat.fact.rights"), value: t("ai.chat.fact.rightsValue") }];
  if (last !== undefined && shown?.timeRange !== undefined) {
    rights.push({
      term: t("ai.chat.fact.range"),
      value: `${when.long(shown.timeRange.from)} – ${when.long(shown.timeRange.to)}`,
    });
  }
  if (results.length > 0 && !changed) {
    rights.push({
      term: t("ai.chat.fact.sent"),
      value: t(excluded > 0 ? "ai.chat.fact.sentExcluded" : "ai.chat.fact.sentValue", {
        rows: number(results.reduce((sum, result) => sum + result.rows, 0)),
        excluded: number(excluded),
      }),
    });
  }
  if (provider !== undefined) {
    rights.push({
      term: t("ai.chat.model"),
      value: `${provider.name} · ${provider.model} (${provider.host})`,
    });
  }
  const effort = [
    calls.length === 0
      ? undefined
      : t(calls.length === 1 ? "ai.chat.fact.callsOne" : "ai.chat.fact.callsMany", {
          count: calls.length,
        }),
    usage === undefined
      ? undefined
      : t("ai.chat.tokens", { count: number(usage.inputTokens + usage.outputTokens) }),
  ].filter((part) => part !== undefined);
  if (effort.length > 0) {
    rights.push({ term: t("ai.chat.fact.effort"), value: effort.join(", ") });
  }
  rights.push({ term: t("ai.chat.fact.proof"), value: t("ai.chat.audited") });

  return (
    <Disclosure
      variant="line"
      summary={t(failed ? "ai.chat.how.failed" : "ai.chat.how.title")}
      meta={facts.length === 0 ? undefined : facts.join(" · ")}
      warning={cut === undefined ? undefined : t("ai.chat.how.cut", { count: number(cut.rows) })}
      open={open}
      onToggle={onToggle}
    >
      <div className="ask-how">
        {calls.length === 0 ? null : (
          <StepList label={t("ai.chat.how.steps")}>
            {calls.map((call) => (
              <CallStep key={call.id} call={call} running={false} main={call === last?.call} />
            ))}
          </StepList>
        )}
        {last === undefined
          ? null
          : (editor ?? (
              <CodeBlock
                code={queryText(last.query)}
                language={queryLanguage(last.query)}
                caption={last.datasource.name}
                copyLabel={t("ai.chat.copyQuery")}
                maxLines={12}
                actions={
                  onEdit === undefined ? undefined : (
                    <Button variant="ghost" size="small" icon="edit" onClick={onEdit}>
                      {t("ai.chat.editQuery")}
                    </Button>
                  )
                }
              />
            ))}
        <FactList items={rights} />
      </div>
    </Disclosure>
  );
}
