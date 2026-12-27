import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import type { TimeRange } from "../../api/generated/shapes";
import { useSourceKinds } from "../datasources/useSourceKinds";
import type { TargetOutcome } from "./results";
import {
  type AskedRange,
  type PanelQueryInput,
  panelRequest,
  usePanelResults,
} from "./usePanelResults";

/** What a panel runs, apart from what an automatic refresh moves (the run, its moment). */
export function questionOf(
  input: PanelQueryInput,
  kindOf: (datasourceId: string) => string | undefined,
): string {
  const { panel, range, asked } = input;
  const { variables, targets, refIds, graphSteps, maxDataPoints } = panelRequest(input, kindOf);
  return JSON.stringify([
    input.orgId,
    input.dashboardId,
    panel.id,
    input.source,
    variables,
    input.source === "draft" ? [targets, [...graphSteps]] : refIds,
    maxDataPoints,
    // What else decides the panel's range, its interval and its answer.
    [panel.timeFrom, panel.timeShift, panel.minInterval, panel.cacheTimeout],
    // The Refresh button asks anew, whatever still runs.
    input.manual ?? null,
    asked === undefined ? [range.from, range.to] : asked.range,
  ]);
}

/** The run a panel shows or waits for, and the last one it was asked for. */
interface Pace {
  question: string;
  run: number;
  range: TimeRange;
  asked: AskedRange | undefined;
  /** The latest run and range the dashboard asked for: later than `run` when it was left out. */
  latest: { run: number; range: TimeRange };
}

export interface PacedPanel {
  /** The run the panel shows or waits for; everything the panel draws goes by it. */
  query: PanelQueryInput;
  results: UseQueryResult<TargetOutcome[]>;
  /** An automatic refresh was left out, since the queries of the run before still ran. */
  skipped: boolean;
}

/**
 * A panel's results at the panel's own pace. An automatic refresh that comes while the panel's
 * queries still run (or wait their turn) is left out: replacing them would start a slow query over
 * and over, and it might never answer. A run whose answer can no longer come ends by itself
 * (`answerWithinMs`). The next refresh after the answer runs again. Anything a
 * person changes (range, variables, the panel, the Refresh button) replaces the running queries at
 * once.
 */
export function usePacedPanel(input: PanelQueryInput, onScreen?: () => boolean): PacedPanel {
  const kindOf = useSourceKinds(input.orgId);
  const question = questionOf(input, kindOf);
  const { run, range, asked } = input;
  const current = (): Pace => ({ question, run, range, asked, latest: { run, range } });
  const [pace, setPace] = useState(current);
  const { latest } = pace;
  // The same run with another range: the same range was picked again.
  const again = latest.run === run && !sameRange(latest.range, range);
  const held = pace.question === question && pace.run !== run && !again;
  const query = held ? { ...input, run: pace.run, range: pace.range, asked: pace.asked } : input;
  const results = usePanelResults(query, onScreen);
  // Set while drawing, as React allows for state derived from the props: no second pass.
  if (!held) {
    if (pace.question !== question || pace.run !== run || again) setPace(current());
  } else if (latest.run !== run) {
    setPace(results.isFetching ? { ...pace, latest: { run, range } } : current());
  }
  return { query, results, skipped: held };
}

function sameRange(a: TimeRange, b: TimeRange): boolean {
  return a.from === b.from && a.to === b.to;
}
