import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Fragment, useEffect, useId } from "react";
import { Button, buttonClass } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { IconButton } from "../../components/IconButton";
import { List, Row } from "../../components/List";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Skeleton } from "../../components/Skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "../../components/Table";
import { hasMessage, type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { formatLimitBytes } from "../../lib/bytes";
import { loadFailure } from "../../lib/loadFailure";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { usePhone } from "../../styles/breakpoints";
import { fetchRuns, REPORTS_KEY, type Report, type ReportRun, reportQuery, runPanels } from "./api";
import { runSeconds } from "./model";
import { ReportLoadFailed } from "./ReportLoadFailed";
import { PanelOutcomes } from "./ReportPreviewPage";
import { codeText, reportErrorText } from "./reasons";
import { ReportPageFrame, useKeptDraftGuard } from "./reportPage";
import { StateLabel, useReports, useReportTime } from "./shared";
import "./reportRuns.css";

/** A run still on its way: the list reads again until it is done. */
const active = (run: ReportRun) => run.status === "queued" || run.status === "running";
const POLL_MS = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A run that failed, was cut short, left someone out or did not run at all. */
export function hasRunProblem(run: ReportRun): boolean {
  return (
    run.status === "failed" ||
    run.status === "partial" ||
    run.status === "suspended" ||
    run.status === "skipped" ||
    run.skippedRecipients > 0
  );
}

/**
 * What started a run, as a word: the schedule, "Jetzt senden", or "Test" for "Nur an mich
 * senden" (board Redesign089, frame 7, D6), and the second attempt after a failure.
 */
function triggerText(t: Translate, run: ReportRun): string {
  if (run.attempt > 1) return t("reports.runs.retry");
  const trigger: string = run.trigger;
  if (trigger === "test") return t("reports.runsPage.trigger.test");
  return t(trigger === "manual" ? "reports.menu.send" : "reports.col.schedule");
}

/** The catalog's next step for a reason, where there is one ("Was du tun kannst"). */
function todoText(t: Translate, code: string): string | null {
  const key = `reports.runsPage.todo.${code.startsWith("reports.") ? code.slice(8) : code}`;
  return hasMessage(key) ? t(key as MessageKey) : null;
}

/**
 * What happened in a run, in sentences from what the server keeps of it: the reason, the
 * second attempt, who was left out and who got the PDF only. Kalzit keeps counts per run, not
 * a list of recipients; so the counts stand here.
 */
function happenedText(t: Translate, run: ReportRun): string[] {
  const lines: string[] = [];
  if (run.error !== null) lines.push(codeText(t, run.error));
  if ((run.trigger as string) === "test") lines.push(t("reports.runsPage.testOnly"));
  if (run.attempt > 1) lines.push(t("reports.runsPage.secondAttempt"));
  if (run.status === "failed") lines.push(t("reports.runsPage.nothingSent"));
  if (run.skippedRecipients > 0) {
    lines.push(t("reports.runsPage.skipped", { count: run.skippedRecipients }));
  }
  if (run.csvWithheld > 0) lines.push(t("reports.runsPage.pdfOnly", { count: run.csvWithheld }));
  if (run.status === "ok" && lines.length === 0) {
    lines.push(t("reports.runsPage.allSent", { count: run.sent }));
  }
  return lines;
}

/**
 * The runs of one report behind the reports switch (board Redesign089, frame 7, D7): one row
 * per run, the result as a word with its reason below, and the row opens to what happened and
 * what to do. `run=` opens a row, `filter=problems` keeps only runs with a problem. Sending again
 * is "Jetzt senden" in the header; rows have no buttons of their own.
 */
export function ReportRunList({ reportId }: { reportId: string }) {
  const { t } = useI18n();
  useDocumentTitle("reports.tab.runs");
  const { orgId } = useReports();
  const report = useQuery({ ...reportQuery(orgId, reportId), enabled: orgId !== "" });
  const leave = useKeptDraftGuard(reportId);
  const failure = loadFailure(report);
  if (failure !== null) {
    return <ReportLoadFailed title={t("reports.loadFailed")} failure={failure} />;
  }
  if (report.data === undefined) {
    return <Skeleton lines={4} />;
  }
  return (
    <ReportPageFrame stored={report.data} width="full">
      <Runs stored={report.data} />
      {leave}
    </ReportPageFrame>
  );
}

function Runs({ stored }: { stored: Report }) {
  const { t, language } = useI18n();
  const ids = useId();
  const phone = usePhone();
  const navigate = useNavigate();
  const { run: open, filter } = useSearch({ from: "/_app/reports/$reportId/runs" });
  const { orgId, status, canWrite, manages } = useReports();
  const time = useReportTime(stored.timeZone);
  const runs = useInfiniteQuery({
    queryKey: [REPORTS_KEY, orgId, "runs", stored.id],
    queryFn: ({ pageParam, signal }) => fetchRuns(orgId, stored.id, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: orgId !== "",
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) => page.items.some(active)) === true ? POLL_MS : false,
  });
  const items = runs.data?.pages.flatMap((page) => page.items) ?? [];
  const problems = items.filter(hasRunProblem);
  const shown = filter === "problems" ? problems : items;
  const seconds = new Intl.NumberFormat(language, {
    style: "unit",
    unit: "second",
    maximumFractionDigits: 1,
  });
  // The last 30 days in one line: how many went out, in part, failed or were left out. The runs
  // come newest first; the pages are loaded on until one reaches past the 30 days, so the line
  // counts all of them, not only the first page.
  const since = Date.now() - 30 * DAY_MS;
  const last = items.at(-1);
  const short =
    runs.hasNextPage &&
    !runs.isFetchingNextPage &&
    !runs.isError &&
    last !== undefined &&
    (last.scheduledFor ?? last.createdAt) >= since;
  // Once per page: the oldest run loaded so far names the page that asks for the next one.
  const oldest = last?.id;
  useEffect(() => {
    if (short && oldest !== undefined) void runs.fetchNextPage();
  }, [short, oldest, runs.fetchNextPage]);
  const recent = items.filter((run) => (run.scheduledFor ?? run.createdAt) >= since);
  const tally = (match: (run: ReportRun) => boolean) => recent.filter(match).length;
  const summary = [
    t("reports.runsPage.sumSent", { count: tally((run) => run.status === "ok") }),
    t("reports.runsPage.sumPartial", { count: tally((run) => run.status === "partial") }),
    t("reports.runsPage.sumFailed", { count: tally((run) => run.status === "failed") }),
    t("reports.runsPage.sumSkipped", {
      count: tally((run) => run.status === "skipped" || run.status === "suspended"),
    }),
  ].join(" · ");
  const editable = canWrite && manages(stored);
  const setSearch = (next: { run?: string | undefined; filter?: "problems" | undefined }) =>
    void navigate({
      to: "/reports/$reportId/runs",
      params: { reportId: stored.id },
      search: { run: open, filter, ...next },
      replace: true,
    });

  if (runs.isPending) {
    return <Skeleton lines={5} />;
  }
  if (runs.isError && runs.data === undefined) {
    return (
      <EmptyState
        icon="alert"
        title={t("reports.runsPage.loadFailed")}
        actions={<Button onClick={() => void runs.refetch()}>{t("common.retry")}</Button>}
      >
        {reportErrorText(t, runs.error)}
      </EmptyState>
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState icon="report" title={t("reports.runs.none")}>
        {stored.nextRunAt === null
          ? null
          : t("reports.runs.noneYet", { at: time.dayTime(stored.nextRunAt) })}
      </EmptyState>
    );
  }
  /** What happened in a run, what to do, its panels, and the way to its settings and preview. */
  const detailBox = (run: ReportRun) => {
    const details = `${ids}-${run.id}`;
    const todo = run.error === null ? null : todoText(t, run.error.code);
    const panels = runPanels(run);
    return (
      <div className="report-runs__details" id={details}>
        <section>
          <h3 className="report-runs__title">{t("reports.runsPage.happened")}</h3>
          {happenedText(t, run).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
        {todo === null ? null : (
          <section>
            <h3 className="report-runs__title">{t("reports.runsPage.whatToDo")}</h3>
            <p>{todo}</p>
          </section>
        )}
        {panels === null ? null : <PanelOutcomes panels={panels} />}
        {editable ? (
          <div className="report-runs__actions">
            <Link
              to="/reports/$reportId"
              params={{ reportId: stored.id }}
              className={buttonClass({ size: "small" })}
            >
              {t("reports.runsPage.openSettings")}
            </Link>
            <Link
              to="/reports/$reportId/preview"
              params={{ reportId: stored.id }}
              className={buttonClass({ size: "small" })}
            >
              {t("reports.preview")}
            </Link>
          </div>
        ) : null}
      </div>
    );
  };
  /** The facts of a run on one line: delivered, how long, how large. */
  const factsOf = (run: ReportRun) => {
    const took = runSeconds(run);
    return [
      active(run) || run.status === "skipped" || run.status === "suspended"
        ? null
        : t("reports.runs.sent", { sent: run.sent, all: run.recipients }),
      took === null ? null : seconds.format(took),
      run.attachmentBytes === null ? null : formatLimitBytes(run.attachmentBytes, language),
    ]
      .filter((part) => part !== null)
      .join(" · ");
  };

  return (
    <div className="report-runs">
      <div className="report-runs__bar">
        {/* A cell of its own, so its width check sees the room it really has. */}
        <div>
          <SegmentedControl
            label={t("reports.runsPage.filter")}
            value={filter ?? "all"}
            options={[
              {
                value: "all",
                label: (
                  <>
                    {t("reports.filter.all")}{" "}
                    <span className="report-runs__count">{items.length}</span>
                  </>
                ),
              },
              {
                value: "problems",
                label: (
                  <>
                    {t("reports.filter.problems")}{" "}
                    <span className="report-runs__count">{problems.length}</span>
                  </>
                ),
              },
            ]}
            onChange={(value) =>
              setSearch({ filter: value === "problems" ? "problems" : undefined })
            }
          />
        </div>
        <p className="report-runs__summary">{t("reports.runsPage.last30", { summary })}</p>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon="check" title={t("reports.runsPage.noProblems")}>
          {t("reports.runsPage.noProblemsHint")}
        </EmptyState>
      ) : phone ? (
        // A run on a phone (frame 9): result and time, the reason, then the facts on one line;
        // the first line opens what happened.
        <List label={t("reports.tab.runs")}>
          {shown.map((run) => {
            const expanded = open === run.id;
            const facts = factsOf(run);
            const when = time.dayTime(run.scheduledFor ?? run.createdAt);
            return (
              <Row
                key={run.id}
                actions={
                  <IconButton
                    icon={expanded ? "chevronDown" : "chevron"}
                    label={t("reports.runsPage.details", { at: when })}
                    aria-expanded={expanded}
                    aria-controls={expanded ? `${ids}-${run.id}` : undefined}
                    onClick={() => setSearch({ run: expanded ? undefined : run.id })}
                  />
                }
              >
                <div className="report-runs__phone">
                  <span className="report-runs__phone-head">
                    <StateLabel state={run.status} quiet={run.status === "ok"} />
                    <span>
                      {when} · {triggerText(t, run)}
                    </span>
                  </span>
                  {run.error === null ? null : (
                    <span className="report-runs__reason">{codeText(t, run.error)}</span>
                  )}
                  {facts === "" ? null : <span className="report-runs__reason">{facts}</span>}
                  {expanded ? detailBox(run) : null}
                </div>
              </Row>
            );
          })}
        </List>
      ) : (
        <TableScroll title={t("reports.tab.runs")}>
          <Table stack shared className="report-runs__table">
            <TableHead>
              <TableRow>
                <TableHeader>{t("reports.runs.time")}</TableHeader>
                <TableHeader>{t("reports.runs.trigger")}</TableHeader>
                <TableHeader>{t("reports.runs.result")}</TableHeader>
                <TableHeader>{t("reports.runs.delivered")}</TableHeader>
                <TableHeader numeric>{t("reports.runs.duration")}</TableHeader>
                <TableHeader numeric>{t("reports.runs.size")}</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((run) => {
                const expanded = open === run.id;
                const took = runSeconds(run);
                const details = `${ids}-${run.id}`;
                return (
                  <Fragment key={run.id}>
                    <TableRow>
                      <TableCell label={t("reports.runs.time")}>
                        <Button
                          variant="ghost"
                          size="small"
                          icon={expanded ? "chevronDown" : "chevron"}
                          aria-expanded={expanded}
                          aria-controls={expanded ? details : undefined}
                          onClick={() => setSearch({ run: expanded ? undefined : run.id })}
                        >
                          {time.dayTime(run.scheduledFor ?? run.createdAt)}
                        </Button>
                      </TableCell>
                      <TableCell label={t("reports.runs.trigger")}>{triggerText(t, run)}</TableCell>
                      <TableCell label={t("reports.runs.result")}>
                        <StateLabel state={run.status} quiet={run.status === "ok"} />
                        {run.error === null ? null : (
                          <span className="report-runs__reason">{codeText(t, run.error)}</span>
                        )}
                      </TableCell>
                      <TableCell label={t("reports.runs.delivered")}>
                        {active(run) || run.status === "skipped" || run.status === "suspended"
                          ? "–"
                          : t("reports.runs.sent", { sent: run.sent, all: run.recipients })}
                      </TableCell>
                      <TableCell numeric label={t("reports.runs.duration")}>
                        {took === null ? "–" : seconds.format(took)}
                      </TableCell>
                      <TableCell numeric label={t("reports.runs.size")}>
                        {run.attachmentBytes === null
                          ? "–"
                          : formatLimitBytes(run.attachmentBytes, language)}
                      </TableCell>
                    </TableRow>
                    {expanded ? (
                      <TableRow>
                        <TableCell colSpan={6}>{detailBox(run)}</TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </TableScroll>
      )}
      {runs.hasNextPage ? (
        <div className="report-runs__more">
          <Button
            size="small"
            aria-disabled={runs.isFetchingNextPage || undefined}
            onClick={() => !runs.isFetchingNextPage && void runs.fetchNextPage()}
          >
            {t("admin.common.showMore")}
          </Button>
        </div>
      ) : null}
      <p className="report-runs__summary">
        {t("reports.runs.footer", { days: status?.limits.historyRetentionDays ?? 90 })}
      </p>
    </div>
  );
}
