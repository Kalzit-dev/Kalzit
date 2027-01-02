import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { Field, QueryResult, TimeRange } from "../../../api/generated/shapes";
import { Button } from "../../../components/Button";
import { Dialog } from "../../../components/Dialog";
import { ResultFrame } from "../../../components/ResultFrame";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "../../../components/Table";
import { useI18n } from "../../../i18n/i18n";
import { formatValue, isNumeric } from "../../../panels/frame";
import { type PanelHost, PanelHostContext } from "../../../panels/host";
import type { PanelModel } from "../../dashboards/model";
import { PanelBody } from "../../dashboards/PanelCard";
import { outcomesOf } from "../../dashboards/results";
import { errorBodyMessage, errorMessage } from "../../dashboards/ui/errors";
import { runQuery } from "../../datasources/api";
import { useOpenInExplore } from "./openInExplore";
import { graphRows, PANEL_TYPES, queryResultOf, sizeOf, type View, viewsOf } from "./result";
import type { SourceRights } from "./rights";
import type { ShownResult } from "./turn";
import { useWhen } from "./when";
import "./ask.css";

/** Rows of a table under an answer before "Show all". */
const ROWS = 10;
/** Rows drawn at most at once: a table in running text is no grid that scrolls in itself. */
const ROWS_LARGE = 1000;

/** The range a panel needs to be drawn with; results without one span their own times. */
const ANY_RANGE: TimeRange = { from: 0, to: 0 };
const NO_ANSWER = { code: "internal", message: "no result for this query" };

/** A result as one of the panels draws it: no title, no steps, nothing to set. */
export function panelOf(type: string, title = ""): PanelModel {
  return {
    id: "ask",
    type,
    title,
    grid: { x: 0, y: 0, w: 24, h: 9 },
    targets: [{ refId: "A", datasourceId: "", query: null }],
    transformations: [],
    options: {},
    fieldConfig: {},
  };
}

/** The range of a result's own times, where its query had none. */
function rangeOf(result: QueryResult, asked: TimeRange | undefined): TimeRange {
  if (asked !== undefined) {
    return asked;
  }
  if (result.shape !== "frame") {
    return ANY_RANGE;
  }
  const times = result.frame.fields
    .filter((field) => field.type === "time" || field.type === "date")
    .flatMap((field) => field.values)
    .filter((value): value is number => typeof value === "number");
  const from = times.reduce((low, value) => Math.min(low, value), Number.POSITIVE_INFINITY);
  const to = times.reduce((high, value) => Math.max(high, value), Number.NEGATIVE_INFINITY);
  return times.length === 0 ? ANY_RANGE : { from, to };
}

/** What a result is and how much of it there is: "Table, 5 rows". */
export function useResultWords(): (result: QueryResult, view?: View) => string {
  const { t, dateLocale } = useI18n();
  return (result, view = viewsOf(result)[0]) => {
    const count = formatValue("number", sizeOf(result), dateLocale);
    return t("ai.chat.result.named", {
      shape: t(`ai.chat.view.${view ?? "table"}`),
      size:
        sizeOf(result) === 1
          ? t(`ai.chat.result.sizeOne.${result.shape}`)
          : t(`ai.chat.result.size.${result.shape}`, { count }),
    });
  };
}

function RowsTable({
  fields,
  rows,
  title,
}: {
  fields: readonly Field[];
  rows: number;
  title: string;
}) {
  const { dateLocale } = useI18n();
  return (
    <div className="ask-rows">
      <TableScroll title={title}>
        <Table grid compact>
          <TableHead>
            <TableRow>
              {fields.map((field, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: columns may share a name.
                <TableHeader key={index} numeric={isNumeric(field.type)}>
                  {field.name}
                </TableHeader>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {Array.from({ length: rows }, (_, row) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows stand in the result's order.
              <TableRow key={row}>
                {fields.map((field, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns may share a name.
                  <TableCell key={index} numeric={isNumeric(field.type)}>
                    {formatValue(field.type, field.values[row], dateLocale)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScroll>
    </div>
  );
}

const rowsOf = (fields: readonly Field[]) =>
  Math.max(0, ...fields.map((field) => field.values.length));

/** The fields a view shows as a table; undefined for a view a panel draws. */
function tableOf(result: QueryResult, view: View): readonly Field[] | undefined {
  if (view === "table" && result.shape === "frame") {
    return result.frame.fields;
  }
  if (result.shape === "graph" && view === "nodes") {
    return graphRows(result.graph.nodes);
  }
  if (result.shape === "graph" && view === "edges") {
    return graphRows(result.graph.edges);
  }
  return undefined;
}

/** All rows of a result, loaded by the person for reading only. */
interface Loaded {
  result: QueryResult;
  at: number;
  /** The source cut this one too. */
  cut: boolean;
}

/**
 * One result under an answer (board Ask091, frames 2 and 7): its rows, chart, graph, documents or
 * spans in one frame without a title, since the words above say what it is. What it shows is what
 * the model got; "Load all rows" runs the query again with the person's rights, for reading only:
 * that result is neither stored nor sent anywhere.
 */
export function AnswerResult({ shown, rights }: { shown: ShownResult; rights: SourceRights }) {
  const { t, dateLocale } = useI18n();
  const when = useWhen();
  const words = useResultWords();
  const { record, result: stored } = shown;
  const kept = queryResultOf(stored.data, stored.truncated);
  const [view, setView] = useState<View | undefined>(undefined);
  const [whole, setWhole] = useState(false);
  const [large, setLarge] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  const datasourceId = stored.datasourceId ?? record.datasource?.id;
  const query = record.query ?? stored.query;
  const openInExplore = useOpenInExplore();
  const load = useMutation({
    mutationFn: async (): Promise<Loaded | { problem: string }> => {
      const timeRange = record.timeRange ?? { from: Date.now() - 24 * 3600 * 1000, to: Date.now() };
      const response = await runQuery(rights.orgId, {
        queries: [{ refId: stored.refId, datasourceId: datasourceId ?? "", query }],
        timeRange,
        variables: {},
      });
      const [outcome] = outcomesOf(response, [stored.refId]);
      if (outcome === undefined || !("result" in outcome)) {
        return { problem: errorBodyMessage(t, outcome?.error ?? NO_ANSWER) };
      }
      const cut =
        outcome.result.shape === "frame" && outcome.result.frame.meta?.rowsTruncated === true;
      return { result: outcome.result, at: Date.now(), cut };
    },
    onSuccess: (all) => {
      if ("result" in all) {
        setLoaded(all);
        setWhole(true);
      }
    },
  });

  if (kept === undefined) {
    return null;
  }
  const problem = load.isError
    ? errorMessage(t, load.error)
    : load.data !== undefined && "problem" in load.data
      ? load.data.problem
      : null;
  const result = loaded?.result ?? kept;
  const views = viewsOf(result);
  const now = view !== undefined && views.includes(view) ? view : (views[0] ?? "table");
  const label = t("ai.chat.result.figure", { what: words(result, now) });
  const size = sizeOf(result);
  const number = (count: number) => formatValue("number", count, dateLocale);
  const table = tableOf(result, now);
  const rows = table === undefined ? 0 : rowsOf(table);
  const limit = whole ? ROWS_LARGE : ROWS;
  // A panel's result came with its dashboard's variables and its own steps: all of it is on the
  // dashboard, which the line of actions opens.
  const own =
    record.dashboard === undefined &&
    query !== undefined &&
    datasourceId !== undefined &&
    rights.mayQuery(datasourceId)
      ? { datasourceId, query }
      : undefined;
  const mayLoad = stored.truncated && own !== undefined;
  // More rows than a table in running text draws: it says how many show, and where all are.
  const partly = table !== undefined && rows > ROWS_LARGE;
  const shownOf = t("ai.chat.result.shownOf", { shown: number(ROWS_LARGE), count: number(rows) });
  const inExplore =
    partly && own !== undefined ? (
      <Button variant="ghost" size="small" onClick={() => openInExplore(own)}>
        {t("ai.chat.openInExplore")}
      </Button>
    ) : null;
  // In the answer a graph is to be looked at; its tools come with the large view.
  const host: PanelHost = { orgId: rights.orgId, reading: true };

  const body = (all: boolean) =>
    table !== undefined ? (
      <RowsTable
        fields={table}
        rows={Math.min(rows, all ? ROWS_LARGE : limit)}
        title={words(result, now)}
      />
    ) : (
      <PanelHostContext value={all ? { orgId: rights.orgId } : host}>
        <div className="ask-panel">
          <PanelBody
            panel={panelOf(PANEL_TYPES[now])}
            title={words(result, now)}
            range={rangeOf(result, record.timeRange)}
            pending={false}
            error={null}
            outcomes={[{ refId: "A", result }]}
            revision={loaded?.at}
            reader
          />
        </div>
      </PanelHostContext>
    );

  const more =
    table !== undefined && rows > limit ? (
      <Button variant="ghost" size="small" onClick={() => setWhole(true)}>
        {partly
          ? t("ai.chat.result.showMore", { count: number(ROWS_LARGE) })
          : t("ai.chat.result.showAll", { count: number(rows) })}
      </Button>
    ) : table !== undefined && whole && rows > ROWS && loaded === null ? (
      <Button variant="ghost" size="small" onClick={() => setWhole(false)}>
        {t("ai.chat.result.showFewer")}
      </Button>
    ) : null;
  const note =
    loaded !== null ? (
      <>
        <span>
          {t(loaded.cut ? "ai.chat.result.loadedCut" : "ai.chat.result.loaded", {
            count: number(size),
            time: when.time(loaded.at),
          })}{" "}
          {partly ? `${shownOf} ` : null}
          {t("ai.chat.result.loadedText", { count: number(sizeOf(kept)) })}
        </span>
        {inExplore}
        <Button
          variant="ghost"
          size="small"
          onClick={() => {
            setLoaded(null);
            setWhole(false);
          }}
        >
          {t("ai.chat.result.backToFirst", { count: number(sizeOf(kept)) })}
        </Button>
      </>
    ) : stored.truncated || more !== null || partly || problem !== null ? (
      <>
        {stored.truncated ? (
          <span>{t("ai.chat.result.firstRows", { count: number(stored.rows) })}</span>
        ) : null}
        {partly && whole ? <span>{shownOf}</span> : null}
        {more}
        {partly && whole ? inExplore : null}
        {mayLoad ? (
          <Button
            variant="ghost"
            size="small"
            loading={load.isPending}
            onClick={() => load.mutate()}
          >
            {t("ai.chat.result.loadAll")}
          </Button>
        ) : null}
        <span role="status">{problem}</span>
      </>
    ) : undefined;

  return (
    <>
      <ResultFrame
        label={label}
        legend={<span className="ask-quiet">{words(result, now)}</span>}
        views={views.map((id) => ({ id, label: t(`ai.chat.view.${id}`) }))}
        view={now}
        onView={setView}
        onEnlarge={() => setLarge(true)}
        height={
          table !== undefined
            ? "auto"
            : now === "timeseries" || now === "trace"
              ? "chart"
              : "canvas"
        }
        state={size === 0 ? "empty" : "ready"}
        note={note === undefined ? undefined : <div className="ask-note">{note}</div>}
      >
        {body(false)}
      </ResultFrame>
      {large ? (
        <Dialog size="large" title={words(result, now)} onClose={() => setLarge(false)}>
          <div className={table === undefined ? "ask-large" : undefined}>{body(true)}</div>
          {partly ? (
            <div className="ask-note">
              <span className="ask-quiet">{shownOf}</span>
              {inExplore}
            </div>
          ) : null}
        </Dialog>
      ) : null}
    </>
  );
}
