import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import type { TimeRange } from "../../api/generated/shapes";
import { useSourceKinds } from "../datasources/useSourceKinds";
import type { VariableValues } from "./model";
import { sameAnswer } from "./panelVariables";
import type { TargetOutcome } from "./results";
import {
  type AskedRange,
  type PanelQueryInput,
  panelRequest,
  usePanelResults,
} from "./usePanelResults";

/**
 * How long a run may take before an automatic refresh replaces it after all: the longest a query
 * may be allowed on the server (`datasources.query_timeout_secs`), so only an answer that can no
 * longer come is given up.
 */
export const RUN_LOST_AFTER_MS = 3_600_000;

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
  /** The values it was asked with; those the panel does not use may have changed since. */
  variables: VariableValues;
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
 * A panel's results at the panel's own pace. A variable the panel does not use changes nothing: the
 * answer stays, with the values it was asked with, which its later pages need. The next run takes
 * all values of then.
 *
 * An automatic refresh that comes while the panel's queries still run (or wait their turn) is left
 * out: replacing them would start a slow query over and over, and it might never answer. The next
 * refresh after the answer runs again. Anything else a person changes (range, a variable the panel uses, the panel, the Refresh button) replaces the
 * running queries at once.
 */
export function usePacedPanel(input: PanelQueryInput, onScreen?: () => boolean): PacedPanel {
  const kindOf = useSourceKinds(input.orgId);
  const { run, range, asked } = input;
  const current = (): Pace => ({
    question: questionOf(input, kindOf),
    run,
    range,
    asked,
    variables: input.variables,
    latest: { run, range },
  });
  const [pace, setPace] = useState(current);
  const { latest } = pace;
  const own: PanelQueryInput = sameAnswer(input, pace.variables, kindOf)
    ? { ...input, variables: pace.variables }
    : input;
  // The same run with another range: the same range was picked again.
  const again = latest.run === run && !sameRange(latest.range, range);
  const same = pace.question === questionOf(own, kindOf) && !again;
  const held = same && pace.run !== run;
  const query = same ? { ...own, run: pace.run, range: pace.range, asked: pace.asked } : input;
  const results = usePanelResults(query, onScreen);
  // Set while drawing, as React allows for state derived from the props: no second pass.
  if (!same) {
    setPace(current());
  } else if (held && latest.run !== run) {
    const lost = (asked?.at ?? 0) - (pace.asked?.at ?? 0) > RUN_LOST_AFTER_MS;
    setPace(results.isFetching && !lost ? { ...pace, latest: { run, range } } : current());
  }
  return { query, results, skipped: held };
}

function sameRange(a: TimeRange, b: TimeRange): boolean {
  return a.from === b.from && a.to === b.to;
}
