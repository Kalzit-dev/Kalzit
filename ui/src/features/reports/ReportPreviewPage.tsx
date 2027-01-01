import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { saveFile } from "../../analysis/api";
import { isApiError } from "../../api/client";
import { BackLink } from "../../components/BackLink";
import { Button, buttonClass } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { Hint } from "../../components/Hint";
import { Notice } from "../../components/Notice";
import { Skeleton } from "../../components/Skeleton";
import { useI18n } from "../../i18n/i18n";
import { formatLimitBytes } from "../../lib/bytes";
import { loadFailure } from "../../lib/loadFailure";
import { showToast } from "../../lib/toasts";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { usePhone } from "../../styles/breakpoints";
import { errorReason } from "../datasources/reasons";
import {
  type PanelOutcome,
  previewAddress,
  previewWithOutcome,
  REPORTS_KEY,
  type Report,
  type ReportInput,
  reportQuery,
  sendTestRun,
  statusOffers,
} from "./api";
import { storedInput } from "./model";
import { ReportLoadFailed } from "./ReportLoadFailed";
import { codeText, reportErrorText } from "./reasons";
import { keptDraft, ReportPageFrame, useKeptDraftGuard } from "./reportPage";
import { ReportsFrame, useReports, useReportTime } from "./shared";
import "./reportPreview.css";

/**
 * Whether the browser refused to show the PDF (one the page made itself, when the server's address
 * is gone), read after the frame's `load`: Safari then leaves
 * the frame empty, without a word and with `pdfViewerEnabled` still true, and gives no document
 * for it, where a PDF it shows has one. Only WebKit can be asked this way: Firefox gives no
 * document for any PDF, one it shows included.
 */
function leftEmpty(frame: HTMLIFrameElement): boolean {
  return navigator.vendor.startsWith("Apple") && frame.contentDocument === null;
}

/**
 * The preview of a report as a page (board Redesign089, frame 6, D4): the PDF on the page in the
 * browser's own viewer, the files next to it with their size against the largest mail, what each
 * panel brings into the report where the server says so (D5), and "Nur an mich senden" where the
 * server offers it (D6). It draws the state in the form, unsaved changes included, with the data
 * of now and the person's own rights; nothing is sent or stored.
 */
export function ReportPreviewPage() {
  const { reportId } = useParams({ from: "/_app/reports/$reportId/preview" });
  const { t } = useI18n();
  useDocumentTitle("reports.preview");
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
  const kept = keptDraft(reportId);
  return (
    <ReportPageFrame stored={report.data}>
      <PreviewBody
        orgId={orgId}
        input={kept?.input ?? storedInput(report.data)}
        changed={kept !== undefined}
        stored={report.data}
      />
      {leave}
    </ReportPageFrame>
  );
}

/** The preview of a report that is not saved yet: the same view as a page without tabs. */
export function NewReportPreviewPage() {
  const { t } = useI18n();
  useDocumentTitle("reports.preview");
  const { orgId } = useReports();
  const leave = useKeptDraftGuard("new");
  const kept = keptDraft("new");
  const title = t("reports.preview");
  return (
    <ReportsFrame
      title={title}
      crumbs={[
        { label: t("reports.title"), link: { to: "/reports" } },
        { label: t("reports.new"), link: { to: "/reports/new" } },
        { label: title },
      ]}
      back={<BackLink link={{ to: "/reports/new" }}>{t("reports.previewPage.back")}</BackLink>}
    >
      {kept === undefined ? (
        <EmptyState icon="report" title={t("reports.previewPage.nothing")}>
          {t("reports.previewPage.nothingHint")}
        </EmptyState>
      ) : (
        <PreviewBody orgId={orgId} input={kept.input} changed={false} stored={undefined} />
      )}
      {leave}
    </ReportsFrame>
  );
}

function PreviewBody({
  orgId,
  input,
  changed,
  stored,
}: {
  orgId: string;
  input: ReportInput;
  /** The form has unsaved changes, and the preview draws them. */
  changed: boolean;
  stored: Report | undefined;
}) {
  const { t, language } = useI18n();
  const time = useReportTime();
  const queryClient = useQueryClient();
  const { status, manages, canWrite } = useReports();
  const name = input.name === "" ? t("reports.new") : input.name;
  const withOutcome = statusOffers(status, "panelOutcome");
  const preview = useQuery({
    queryKey: [REPORTS_KEY, orgId, "preview", input, withOutcome],
    queryFn: ({ signal }) => previewWithOutcome(orgId, { ...input, name }, withOutcome, signal),
    // Drawn once per visit and on "Neu rendern": a preview costs a run's worth of queries. It
    // stays while the person looks at another tab of the report.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 5 * 60_000,
    retry: false,
    enabled: orgId !== "" && status !== undefined,
  });
  const test = useMutation({
    mutationFn: () => sendTestRun(orgId, stored?.id ?? ""),
    onSuccess: async () => {
      showToast({ message: t("reports.previewPage.testQueued") });
      await queryClient.invalidateQueries({ queryKey: [REPORTS_KEY, orgId, "runs"] });
    },
    // A test follows the recipients' rule (board Redesign089, D6): refused for the caller's
    // missing read access to the dashboard (`reports.test_no_dashboard`), nothing is sent and
    // that stays on the page. Every other refusal is an error like any other.
    onError: (error) => {
      if (!noDashboardRead(error)) {
        showToast({ message: reportErrorText(t, error), error: true });
      }
    },
  });
  const testRefused = test.isError && noDashboardRead(test.error);
  const file = preview.data?.file;
  const mailBytes = preview.data?.mailBytes ?? 0;
  const outcome = preview.data?.outcome ?? null;
  const fileId = preview.data?.fileId ?? null;
  // The frame takes the file from the server: Safari shows no PDF there that the page made itself.
  // Asked once per visit, so the frame never loads a second time; later the page's own copy stands
  // in, as the server keeps the file for a few minutes only.
  const address = useQuery({
    queryKey: [REPORTS_KEY, orgId, "previewAddress", fileId],
    queryFn: ({ signal }) => previewAddress(orgId, fileId ?? "", signal),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
    enabled: fileId !== null,
  });
  // The page's own copy, for "Öffnen" and that case; given back when the page goes.
  const [url, setUrl] = useState<string | null>(null);
  // A phone embeds no PDF: there the files with "Öffnen" stand alone (D4, frame 9).
  const phone = usePhone();
  const [emptyUrl, setEmptyUrl] = useState<string | null>(null);
  // The box keeps its height until there is something to show in it.
  const waiting =
    preview.isPending ||
    (fileId !== null && address.isPending) ||
    (file !== undefined && url === null);
  const frameUrl = waiting ? null : (address.data ?? url);
  // A browser without a PDF viewer of its own may show an empty frame: a line above it says so.
  const viewer =
    typeof navigator === "undefined" ||
    (navigator.pdfViewerEnabled !== false && (frameUrl === null || emptyUrl !== frameUrl));
  useEffect(() => {
    if (file === undefined) return;
    // Typed as a PDF, so the browser shows it instead of saving it.
    const created = URL.createObjectURL(new Blob([file.blob], { type: "application/pdf" }));
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [file]);
  const ready = file === undefined || url === null ? null : { file, url };
  const maxBytes = status?.limits.maxAttachmentBytes;
  const tooLarge = file !== undefined && maxBytes !== undefined && mailBytes > maxBytes;
  const withCsv = input.formats.includes("csv");
  const redraw = () =>
    void queryClient.refetchQueries({
      queryKey: [REPORTS_KEY, orgId, "preview", input, withOutcome],
    });
  const testHint = useId();
  const offersTest =
    stored !== undefined && canWrite && manages(stored) && statusOffers(status, "testRun");

  return (
    <div className="report-preview-page">
      {changed ? <Notice>{t("reports.previewPage.changed")}</Notice> : null}
      {/* While the server renders, the line keeps its room, so the page below stays in place. */}
      {preview.isError ? null : (
        <p
          className={`report-preview-page__status${preview.isPending ? " report-preview-page__status--pending" : ""}`}
          aria-hidden={preview.isPending || undefined}
        >
          <span>{t("reports.previewPage.drawn", { time: time.clock(preview.dataUpdatedAt) })}</span>
          <Button size="small" onClick={redraw}>
            {t("reports.previewPage.redraw")}
          </Button>
        </p>
      )}
      {tooLarge && maxBytes !== undefined && file !== undefined ? (
        <Notice tone="warning">
          {t("reports.previewPage.tooLarge", {
            size: formatLimitBytes(mailBytes, language),
            max: formatLimitBytes(maxBytes, language),
          })}
        </Notice>
      ) : null}
      {preview.isError ? (
        <Notice
          tone="danger"
          role="alert"
          actions={
            <Button size="small" onClick={redraw}>
              {t("common.retry")}
            </Button>
          }
        >
          {t("reports.previewPage.failed", { reason: reportErrorText(t, preview.error) })}
        </Notice>
      ) : null}
      <div className="report-preview-page__layout">
        {phone ? null : (
          <div className="report-preview-page__document" aria-busy={waiting || undefined}>
            {waiting ? (
              <div className="report-preview-page__pending" role="status">
                <p className="report-preview-page__pending-title">{t("reports.preview.loading")}</p>
                <p>{t("reports.previewPage.pendingHint")}</p>
              </div>
            ) : frameUrl === null ? null : (
              <>
                {viewer ? null : (
                  // Without a PDF viewer of its own the frame stays empty in some browsers: the
                  // line above it says so and points to "Öffnen" and "Herunterladen" beside it.
                  <p className="report-preview-page__hint">
                    <span className="report-preview-page__hint-title">
                      {t("reports.previewPage.noViewer")}
                    </span>{" "}
                    {t("reports.previewPage.noViewerHint")}
                  </p>
                )}
                <iframe
                  className="report-preview-page__frame"
                  src={frameUrl}
                  title={name}
                  onLoad={(event) => {
                    if (leftEmpty(event.currentTarget)) setEmptyUrl(frameUrl);
                  }}
                />
              </>
            )}
          </div>
        )}
        <aside className="report-preview-page__side" aria-label={t("reports.previewPage.files")}>
          <Card title={t("reports.previewPage.files")} titleAs="h2" padded>
            {/* After a failed "Neu rendern" the last file stays, as it does in the frame. */}
            {preview.isError && file === undefined ? (
              <p className="report-preview-page__muted">–</p>
            ) : (
              // Laid out from the start, the name and the size empty: what stands below, the test
              // mail included, can be used while the server renders and stays in place.
              <>
                <ul className="report-preview-page__files" aria-busy={ready === null || undefined}>
                  <li>
                    <span className="report-file__mark" aria-hidden="true">
                      PDF
                    </span>
                    <span className="report-preview-page__file">
                      <span
                        className="report-preview-page__name"
                        title={ready === null ? undefined : ready.file.filename}
                      >
                        {ready === null ? t("common.loading") : ready.file.filename}
                      </span>
                      <span className="report-preview-page__muted">
                        {ready === null
                          ? "–"
                          : maxBytes === undefined
                            ? formatLimitBytes(mailBytes, language)
                            : t("reports.preview.size", {
                                size: formatLimitBytes(mailBytes, language),
                                max: formatLimitBytes(maxBytes, language),
                              })}
                      </span>
                    </span>
                  </li>
                </ul>
                {withCsv ? (
                  <p className="report-preview-page__muted">
                    {t(
                      input.csvOneFile === true
                        ? "reports.previewPage.csvOneAtRun"
                        : "reports.previewPage.csvAtRun",
                    )}
                  </p>
                ) : null}
                {ready === null ? (
                  <div
                    className="report-preview-page__actions report-preview-page__actions--pending"
                    aria-hidden="true"
                  >
                    <span className={buttonClass({})}>{t("reports.preview.open")}</span>
                    <span className={buttonClass({})}>{t("reports.preview.download")}</span>
                  </div>
                ) : (
                  <div className="report-preview-page__actions">
                    <a
                      className={buttonClass({})}
                      href={ready.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t("reports.preview.open")}
                    </a>
                    <Button onClick={() => saveFile(ready.file)}>
                      {t("reports.preview.download")}
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
          {offersTest ? (
            <div className="report-preview-page__test">
              <Button
                aria-disabled={test.isPending || undefined}
                aria-describedby={testHint}
                onClick={() => !test.isPending && test.mutate()}
              >
                {t("reports.previewPage.testRun")}
              </Button>
              <Hint id={testHint}>{t("reports.previewPage.testHint")}</Hint>
              {testRefused ? (
                <Notice tone="danger" role="alert">
                  {t("reports.previewPage.testRefused", {
                    dashboard: stored?.dashboardTitle ?? "",
                  })}{" "}
                  {t("reports.previewPage.testRefusedHint")}
                </Notice>
              ) : null}
            </div>
          ) : null}
          <p className="report-preview-page__muted">{t("reports.previewPage.note")}</p>
          {/* Last: how tall it gets is known only once the server has rendered. */}
          {outcome === null ? null : <PanelOutcomes panels={outcome.panels} />}
        </aside>
      </div>
    </div>
  );
}

/** "Was im Bericht steht" (D5): each panel, whether it is in the PDF and the CSV, and why not. */
export function PanelOutcomes({ panels }: { panels: readonly PanelOutcome[] }) {
  const { t } = useI18n();
  const shown = panels.filter((panel) => panel.pdf).length;
  return (
    <Card
      title={t("reports.previewPage.contains")}
      titleAs="h2"
      padded
      headerEnd={
        <span className="report-preview-page__muted">
          {t("reports.previewPage.shown", { shown, all: panels.length })}
        </span>
      }
    >
      <ul className="report-preview-page__panels">
        {panels.map((panel) => (
          <li key={panel.panelId}>
            <span className="report-preview-page__name">{panel.title}</span>
            <span className="report-preview-page__muted">
              {[
                t(panel.pdf ? "reports.previewPage.inPdf" : "reports.previewPage.notInPdf"),
                panel.csv.length > 0 ? t("reports.previewPage.asCsv") : null,
                panel.reason === null ? null : codeText(t, panel.reason),
              ]
                .filter((part) => part !== null)
                .join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The test run was refused because the caller cannot read the report's dashboard. */
function noDashboardRead(error: unknown): boolean {
  return (
    isApiError(error, "forbidden") && errorReason(error)?.reason === "reports.test_no_dashboard"
  );
}
