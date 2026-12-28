import { queryOptions } from "@tanstack/react-query";
import {
  type DownloadedFile,
  expectShape,
  isApiError,
  isRecord,
  requestFile,
} from "../../api/client";
import type {
  Page,
  PanelOutcome,
  Report,
  ReportInput,
  ReportOutcome,
  ReportPreview,
  ReportRun,
  ReportsStatus,
  ReportTakeover,
} from "../../api/generated/shapes";
import { withBase } from "../../lib/basePath";
import { orgPath, send } from "../datasources/api";

/**
 * Scheduled reports of an organization (docs/api/reports.md): the reports, their runs, the
 * preview of a draft and the status with the limits in force. The server checks every right;
 * the UI only hides what a person may not do.
 */

export type {
  PanelOutcome,
  PanelResult,
  Recipient,
  RecipientView,
  Report,
  ReportFormat,
  ReportInput,
  ReportLanguage,
  ReportOutcome,
  ReportPreview,
  ReportRun,
  ReportsStatus,
  ReportTakeover,
  RunStatus,
  Schedule,
  Weekday,
} from "../../api/generated/shapes";

function isStatus(value: unknown): value is ReportsStatus {
  return isRecord(value) && typeof value.enabled === "boolean" && isRecord(value.limits);
}

export function isReport(value: unknown): value is Report {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    isRecord(value.schedule) &&
    Array.isArray(value.recipients) &&
    Array.isArray(value.formats)
  );
}

function isRun(value: unknown): value is ReportRun {
  return isRecord(value) && typeof value.id === "string" && typeof value.status === "string";
}

function isPageOf<T>(item: (value: unknown) => value is T) {
  return (value: unknown): value is Page<T> =>
    isRecord(value) && Array.isArray(value.items) && value.items.every(item);
}

const isReportPage = isPageOf(isReport);
const isRunPage = isPageOf(isRun);

const path = (orgId: string, ...rest: string[]) => orgPath(orgId, "reports", ...rest);

export async function fetchStatus(orgId: string, signal?: AbortSignal): Promise<ReportsStatus> {
  const value = await send("GET", path(orgId, "status"), undefined, signal);
  return expectShape(value, isStatus, "reports status");
}

/** Every report the person may see: an organization has at most a few hundred. */
export async function fetchReports(orgId: string, signal?: AbortSignal): Promise<Report[]> {
  const all: Report[] = [];
  let cursor: string | null = null;
  do {
    const query: string = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
    const value = await send("GET", `${path(orgId)}?limit=200${query}`, undefined, signal);
    const page: Page<Report> = expectShape(value, isReportPage, "reports");
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return all;
}

export async function fetchReport(orgId: string, id: string, signal?: AbortSignal) {
  return expectShape(await send("GET", path(orgId, id), undefined, signal), isReport, "report");
}

export async function createReport(orgId: string, input: ReportInput): Promise<Report> {
  return expectShape(await send("POST", path(orgId), input), isReport, "report");
}

export async function updateReport(orgId: string, id: string, input: ReportInput) {
  return expectShape(await send("PUT", path(orgId, id), input), isReport, "report");
}

export async function deleteReport(orgId: string, id: string): Promise<void> {
  await send("DELETE", path(orgId, id));
}

/** Queues a run now; it goes to every recipient, like a scheduled one. */
export async function sendNow(orgId: string, id: string): Promise<ReportRun> {
  const value = await send("POST", path(orgId, id, "send"));
  if (!isRecord(value) || !isRun(value.run)) {
    return expectShape(undefined, isRun, "report run");
  }
  return value.run;
}

/**
 * "Send only to me" (Redesign089 D6): queues a run of the report as saved that goes only to the
 * signed-in person; it shows among the runs as a test.
 */
export async function sendTestRun(orgId: string, id: string): Promise<ReportRun> {
  const value = await send("POST", path(orgId, id, "test"));
  if (!isRecord(value) || !isRun(value.run)) {
    return expectShape(undefined, isRun, "report run");
  }
  return value.run;
}

export async function fetchRuns(
  orgId: string,
  id: string,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<Page<ReportRun>> {
  const query = cursor === undefined ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  const value = await send("GET", `${path(orgId, id, "runs")}${query}`, undefined, signal);
  return expectShape(value, isRunPage, "report runs");
}

/** The PDF of a draft, drawn by the server with the caller's rights; nothing is stored or sent. */
export function previewReport(
  orgId: string,
  input: ReportInput,
  signal?: AbortSignal,
): Promise<DownloadedFile> {
  return requestFile(path(orgId, "preview"), input, { signal });
}

function isPreview(value: unknown): value is ReportPreview {
  return (
    isRecord(value) &&
    typeof value.pdf === "string" &&
    isRecord(value.outcome) &&
    Array.isArray(value.outcome.panels)
  );
}

/**
 * The PDF of a draft with what each panel comes to (Redesign089 D5): in the PDF or not, its CSV
 * files, and why something is missing. The file comes as base64; nothing is stored or sent.
 */
export async function previewReportWithOutcome(
  orgId: string,
  input: ReportInput,
  signal?: AbortSignal,
): Promise<ReportPreview> {
  const value = await send("POST", `${path(orgId, "preview")}?outcome=true`, input, signal);
  return expectShape(value, isPreview, "report preview");
}

/**
 * Pauses or resumes a report on the version the caller saw (`409 version_conflict` otherwise).
 * Pausing never checks the report's content; resuming checks it as a save would.
 */
export async function setReportPaused(
  orgId: string,
  id: string,
  version: number,
  paused: boolean,
): Promise<Report> {
  const value = await send("POST", path(orgId, id, paused ? "pause" : "resume"), { version });
  return expectShape(value, isReport, "report");
}

/**
 * Takes over a suspended report on the version the caller saw (`409 version_conflict`
 * otherwise): the caller becomes its creator, and recipients who may no longer get it are
 * dropped and counted.
 */
export async function takeOverReport(
  orgId: string,
  id: string,
  version: number,
): Promise<ReportTakeover> {
  const value = await send("POST", path(orgId, id, "takeover"), { version });
  return expectShape(value, isTakeover, "report takeover");
}

function isTakeover(value: unknown): value is ReportTakeover {
  return isRecord(value) && isReport(value.report) && typeof value.recipientsRemoved === "number";
}

/**
 * As `setReportPaused`, for the pages that hold no draft: when someone changed the report in the
 * meantime, the switch is set once more on the version the server answered with.
 */
export async function setLatestPaused(
  orgId: string,
  report: Report,
  paused: boolean,
): Promise<Report> {
  try {
    return await setReportPaused(orgId, report.id, report.version, paused);
  } catch (error) {
    if (isApiError(error, "version_conflict") && isReport(error.current)) {
      return setReportPaused(orgId, report.id, error.current.version, paused);
    }
    throw error;
  }
}

export const REPORTS_KEY = "reports";

/** The status changes with settings only; the navigation reads it on every page. */
const STATUS_STALE_MS = 60_000;

export function statusQuery(orgId: string) {
  return queryOptions({
    queryKey: [REPORTS_KEY, orgId, "status"],
    queryFn: ({ signal }) => fetchStatus(orgId, signal),
    staleTime: STATUS_STALE_MS,
  });
}

export function reportsQuery(orgId: string) {
  return queryOptions({
    queryKey: [REPORTS_KEY, orgId, "list"],
    queryFn: ({ signal }) => fetchReports(orgId, signal),
    staleTime: 30_000,
  });
}

export function reportQuery(orgId: string, id: string) {
  return queryOptions({
    queryKey: [REPORTS_KEY, orgId, "one", id],
    queryFn: ({ signal }) => fetchReport(orgId, id, signal),
  });
}

/** The per-panel outcome a run carries (D5); null for a run that made nothing or is older. */
export function runPanels(run: ReportRun): PanelOutcome[] | null {
  return run.outcome?.panels ?? null;
}

/** Whether the server offers the per-panel outcome (D5) and the run only to oneself (D6). */
export function statusOffers(
  status: ReportsStatus | undefined,
  part: "panelOutcome" | "testRun",
): boolean {
  return status?.[part] === true;
}

/** A preview as the page shows it: the file, its size in a mail and, where offered, the outcome. */
export interface PreviewResult {
  file: DownloadedFile;
  /** The size in a mail when the server says it, else the file's own size. */
  mailBytes: number;
  outcome: ReportOutcome | null;
  /** Where the server keeps the same file for a few minutes, for the frame; null without one. */
  fileId: string | null;
}

/**
 * The preview of a draft: with the outcome per panel where the server offers it (JSON with the
 * PDF as base64, `previewReportWithOutcome`), otherwise the PDF alone. Nothing is stored or sent.
 */
export async function previewWithOutcome(
  orgId: string,
  input: ReportInput,
  withOutcome: boolean,
  signal?: AbortSignal,
): Promise<PreviewResult> {
  if (!withOutcome) {
    const file = await previewReport(orgId, input, signal);
    return { file, mailBytes: file.blob.size, outcome: null, fileId: null };
  }
  const preview = await previewReportWithOutcome(orgId, input, signal);
  const bytes = Uint8Array.from(atob(preview.pdf), (char) => char.charCodeAt(0));
  return {
    file: {
      blob: new Blob([bytes], { type: "application/pdf" }),
      filename: preview.outcome.pdfFile ?? "report.pdf",
    },
    mailBytes: preview.attachmentBytes,
    outcome: preview.outcome,
    fileId: preview.fileId,
  };
}

/**
 * The address of a preview's PDF on the server, or null when it leads nowhere any more: the file
 * is kept for a few minutes only, on the one server that drew it. Asked before a frame opens it,
 * as a frame shows an error's text like a page and says nothing about it.
 */
export async function previewAddress(
  orgId: string,
  fileId: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const address = path(orgId, "preview", fileId);
  try {
    await send("HEAD", address, undefined, signal);
    return withBase(address);
  } catch (error) {
    if (isApiError(error)) return null;
    throw error;
  }
}
