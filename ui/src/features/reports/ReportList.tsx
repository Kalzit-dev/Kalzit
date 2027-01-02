import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button, buttonClass } from "../../components/Button";
import { ContextMenu, type useRowContextMenu } from "../../components/ContextMenu";
import { CutText } from "../../components/CutText";
import { EmptyState } from "../../components/EmptyState";
import { List, Row } from "../../components/List";
import { ListStep } from "../../components/ListArea";
import { ListSearch, ListToolbar, ListToolbarEnd } from "../../components/ListToolbar";
import { Notice } from "../../components/Notice";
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
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { type Translate, useI18n } from "../../i18n/i18n";
import { usePhone } from "../../styles/breakpoints";
import type { Report } from "./api";
import { type FormatChoice, recipientsText, scheduleText } from "./model";
import { codeText } from "./reasons";
import type { ReportFilter } from "./routes";
import { StateLabel, useReportTime } from "./shared";
import "./reportList.css";

export type ListFilter = ReportFilter | "all";

export interface ReportListProps {
  /** The state of the list's request. */
  load: { pending: boolean; error: string | null; retry: () => void };
  /** Every report on the page (the dashboard's only, with `dashboard=`), before search and filter. */
  total: number;
  shown: readonly Report[];
  filters: readonly ListFilter[];
  filter: ListFilter;
  count: (filter: ListFilter) => number;
  onFilter: (filter: ListFilter) => void;
  text: string;
  onText: (text: string) => void;
  zone: string;
  /** The note over the list when it shows one dashboard's reports. */
  dashboardNote: ReactNode;
  /** The note over the list when the organization has all the reports it may. */
  fullNote: ReactNode;
  /** "Neuer Bericht", where the person may add one. */
  add: ReactNode;
  meId: string;
  canWrite: boolean;
  full: boolean;
  entries: (report: Report) => ToolbarMenuEntry[];
  rowMenu: ReturnType<typeof useRowContextMenu>;
  menuLabel: (report: Report) => string;
  /** "Übernehmen" for a suspended report, where the person may take it over. */
  takeover?: ((report: Report) => (() => void) | undefined) | undefined;
}

/** Suspended, or the last run did not go through in full: what "Mit Problemen" lists here. */
export function hasListProblem(report: Report): boolean {
  const run = report.lastRun;
  return (
    report.suspended !== null ||
    (run !== null &&
      (run.status === "failed" || run.status === "suspended" || run.status === "partial"))
  );
}

/** The files a report sends, in words: "PDF", "CSV", "PDF und CSV". */
function formatChoice(report: Report): FormatChoice {
  if (report.formats.length > 1) return "both";
  return report.formats[0] === "csv" ? "csv" : "pdf";
}

/** Whether a report sends the whole dashboard or how many of its panels. */
function scopeText(t: Translate, report: Report): string {
  return report.panelIds === null
    ? t("reports.list.whole")
    : report.panelIds.length === 1
      ? t("reports.list.panel")
      : t("reports.list.panels", { count: report.panelIds.length });
}

/** Whose rights a report runs with, as a part of a line. */
function creatorText(t: Translate, report: Report, meId: string): string {
  return report.ownerName === null
    ? t("reports.ownerGone")
    : report.ownerId === meId
      ? t("reports.list.byYou")
      : t("reports.list.by", { name: report.ownerName });
}

/** The second line under a report's name: dashboard, scope, files, creator. */
export function contentLine(t: Translate, report: Report, meId: string): string {
  return [
    report.dashboardTitle,
    scopeText(t, report),
    t(`reports.sentence.format.${formatChoice(report)}`),
    creatorText(t, report, meId),
  ].join(" · ");
}

/**
 * The problem of a report as one sentence for its row (frame 3, R2): why it is suspended and when
 * it runs again, or how its last run went wrong. Null when it runs normally.
 */
export function problemText(t: Translate, report: Report): string | null {
  if (report.suspended !== null) {
    return `${codeText(t, report.suspended)} ${t("reports.list.resumes")}`;
  }
  const run = report.lastRun;
  if (run === null) return null;
  if (run.status === "failed" || run.status === "suspended") {
    return run.error === null ? t("reports.reason.internal") : codeText(t, run.error);
  }
  if (run.status === "partial") {
    return t("reports.list.partial", {
      sent: run.sent,
      count: run.recipients,
      skipped: run.skippedRecipients,
    });
  }
  return null;
}

/**
 * The list of reports when the reports switch is on (board Redesign089, frame 3 and the list
 * states of frame 8, D1): five columns; the format and the creator in the second line under the
 * name; paused and suspended as a word next to the name, never only as a paler row; the reason of
 * a problem in the row, with the one step that helps. The page (ReportsPage) keeps the data, the
 * filters, the row menu and its dialogs; this draws them.
 */
export function ReportList(props: ReportListProps) {
  const { t } = useI18n();
  const { load, total, shown } = props;
  const phone = usePhone();
  const toolbar = (
    <ListToolbar>
      <ListSearch
        label={t("reports.search")}
        placeholder={t("reports.searchPlaceholder")}
        value={props.text}
        onChange={props.onText}
      />
      {/* A cell of its own, so its width check sees the room it really has. */}
      <div>
        <SegmentedControl
          label={t("reports.filter.label")}
          value={props.filter}
          options={props.filters.map((filter) => ({
            value: filter,
            label: (
              <>
                {t(`reports.filter.${filter}`)}{" "}
                <span className="report-list__count">{props.count(filter)}</span>
              </>
            ),
          }))}
          onChange={props.onFilter}
        />
      </div>
      <ListToolbarEnd>
        <span className="report-list__zone">{t("reports.zone", { zone: props.zone })}</span>
      </ListToolbarEnd>
    </ListToolbar>
  );

  if (load.error !== null) {
    return (
      <EmptyState
        icon="alert"
        title={t("reports.list.loadFailed")}
        action={{ label: t("common.retry"), onClick: load.retry }}
      >
        {`${load.error} ${t("reports.list.keepRunning")}`}
      </EmptyState>
    );
  }
  if (load.pending) {
    return (
      <div className="report-list" aria-busy="true">
        {toolbar}
        <div className="report-list__loading">
          <Skeleton lines={3} />
        </div>
      </div>
    );
  }
  if (total === 0) {
    return (
      <EmptyState
        icon="file"
        title={t("reports.empty.title")}
        actions={props.add ?? undefined}
        steps={(["dashboard", "recipients", "schedule"] as const).map((step) => ({
          title: t(`reports.empty.step.${step}`),
          text: t(`reports.empty.step.${step}Text`),
        }))}
      >
        {t("reports.empty.text")}
      </EmptyState>
    );
  }
  return (
    <div className="report-list">
      {props.fullNote}
      {toolbar}
      {props.dashboardNote}
      {shown.length === 0 ? (
        <p className="report-list__none">{t("reports.noMatch")}</p>
      ) : phone ? (
        <>
          <ContextMenu {...props.rowMenu.props} />
          <List label={t("reports.title")} {...props.rowMenu.trigger}>
            {shown.map((report) => (
              <PhoneReportRow key={report.id} report={report} {...props} />
            ))}
          </List>
        </>
      ) : (
        <TableScroll title={t("reports.title")}>
          <ContextMenu {...props.rowMenu.props} />
          <Table stack shared className="report-list__table" {...props.rowMenu.trigger}>
            <TableHead>
              <TableRow>
                <TableHeader share="name">{t("reports.list.col.report")}</TableHeader>
                <TableHeader step={2}>{t("reports.list.col.dashboard")}</TableHeader>
                <TableHeader step={2}>{t("reports.list.col.content")}</TableHeader>
                <TableHeader>{t("reports.col.schedule")}</TableHeader>
                <TableHeader>{t("reports.col.recipients")}</TableHeader>
                <TableHeader>{t("reports.col.next")}</TableHeader>
                <TableHeader>{t("reports.col.last")}</TableHeader>
                <TableHeader step={3}>{t("reports.list.col.creator")}</TableHeader>
                <TableHeader step={3}>{t("reports.list.col.zone")}</TableHeader>
                <TableHeader actions>
                  <span className="visually-hidden">{t("reports.col.actions")}</span>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((report) => (
                <ReportRow key={report.id} report={report} {...props} />
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      )}
    </div>
  );
}

/**
 * A report on a phone (board Redesign089, frame 9): two lines instead of stacked columns, the
 * name with its state word, then schedule and recipients; the reason of a problem, or the next
 * run, as the third. The name opens the report, and a touch on the row's text does too.
 */
function PhoneReportRow({ report, ...props }: ReportListProps & { report: Report }) {
  const { t, dateLocale } = useI18n();
  // In the schedule's zone, as the report's own page writes its next run.
  const time = useReportTime(report.timeZone);
  const quiet = report.paused || report.suspended !== null;
  const problem = problemText(t, report);
  const third =
    problem ??
    (report.nextRunAt === null || quiet
      ? null
      : `${t("reports.col.next")} ${time.dayTime(report.nextRunAt)}`);
  return (
    <Row
      {...props.rowMenu.row(report.id)}
      interactive
      actions={
        <ToolbarMenu label={props.menuLabel(report)} icon="more" entries={props.entries(report)} />
      }
    >
      <div className="report-list__phone">
        <span className="report-list__title">
          {/* In a span of its own, so the link stays a link in text (WCAG 2.5.8). */}
          <span>
            <Link
              to="/reports/$reportId"
              params={{ reportId: report.id }}
              className="report-list__phone-name"
            >
              {report.name}
            </Link>
          </span>
          {report.suspended !== null ? (
            <StateLabel state="suspended" />
          ) : report.paused ? (
            <StateLabel state="paused" />
          ) : null}
        </span>
        <span className="report-list__sub">
          {scheduleText(t, dateLocale, report.schedule)} · {recipientsText(t, report.recipients)}
        </span>
        {third === null ? null : <span className="report-list__sub">{third}</span>}
      </div>
    </Row>
  );
}

function ReportRow({ report, ...props }: ReportListProps & { report: Report }) {
  const { t, dateLocale } = useI18n();
  // In the schedule's zone, as the report's own page writes its next run.
  const time = useReportTime(report.timeZone);
  const quiet = report.paused || report.suspended !== null;
  const problem = problemText(t, report);
  const takeover = props.takeover?.(report);
  const run = report.lastRun;
  const failed = run !== null && (run.status === "failed" || run.status === "suspended");
  return (
    <TableRow {...props.rowMenu.row(report.id)}>
      <TableCell>
        <span className="report-list__title">
          <Link to="/reports/$reportId" params={{ reportId: report.id }}>
            {report.name}
          </Link>
          {report.suspended !== null ? (
            <StateLabel state="suspended" />
          ) : report.paused ? (
            <StateLabel state="paused" />
          ) : null}
        </span>
        <ListStep until={2}>
          <CutText className="report-list__sub" text={contentLine(t, report, props.meId)} />
        </ListStep>
        {/* Until the creator has a column of their own. */}
        <ListStep from={2} until={3}>
          <CutText className="report-list__sub" text={creatorText(t, report, props.meId)} />
        </ListStep>
        {problem === null ? null : (
          <span className="report-list__problem">
            {problem}{" "}
            {report.suspended !== null && takeover !== undefined ? (
              <Button variant="link" onClick={takeover}>
                {t("reports.takeover.action")}
              </Button>
            ) : null}
            {report.suspended !== null && takeover !== undefined && props.canWrite && !props.full
              ? " "
              : null}
            {report.suspended !== null && props.canWrite && !props.full ? (
              <Link
                to="/reports/new"
                search={{ copy: report.id }}
                className={buttonClass({ variant: "link" })}
              >
                {t("reports.list.copy")}
              </Link>
            ) : failed ? (
              <Link
                to="/reports/$reportId/runs"
                params={{ reportId: report.id }}
                search={{ run: report.lastRun?.id }}
                className={buttonClass({ variant: "link" })}
              >
                {t("reports.list.viewRun")}
              </Link>
            ) : null}
          </span>
        )}
      </TableCell>
      <TableCell step={2}>{report.dashboardTitle}</TableCell>
      <TableCell step={2}>
        {[scopeText(t, report), t(`reports.sentence.format.${formatChoice(report)}`)].join(" · ")}
      </TableCell>
      <TableCell label={t("reports.col.schedule")}>
        {scheduleText(t, dateLocale, report.schedule)}
      </TableCell>
      <TableCell label={t("reports.col.recipients")}>
        {recipientsText(t, report.recipients)}
      </TableCell>
      <TableCell label={t("reports.col.next")} muted={quiet}>
        {report.nextRunAt === null || quiet ? "–" : time.dayTime(report.nextRunAt)}
      </TableCell>
      <TableCell label={t("reports.col.last")}>
        {run === null ? (
          <span className="report-list__sub">–</span>
        ) : (
          <span className="report-list__last">
            <StateLabel state={run.status} quiet={run.status === "ok"} />
            <span className="report-list__sub">
              {time.dayTime(run.finishedAt ?? run.createdAt)}
            </span>
          </span>
        )}
      </TableCell>
      <TableCell step={3}>
        {report.ownerId === props.meId
          ? t("reports.list.you")
          : (report.ownerName ?? t("reports.ownerGone"))}
      </TableCell>
      <TableCell step={3}>{report.timeZone}</TableCell>
      <TableCell actions>
        <ToolbarMenu label={props.menuLabel(report)} icon="more" entries={props.entries(report)} />
      </TableCell>
    </TableRow>
  );
}

/** The note over the list that the organization has all the reports it may. */
export function FullNote({ max }: { max: number }) {
  const { t } = useI18n();
  return (
    <Notice role="status">
      {t("reports.reason.too_many", { max })} {t("reports.list.fullHint")}
    </Notice>
  );
}
