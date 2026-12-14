import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { saveFile } from "../../analysis/api";
import { Button, buttonClass } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { Notice } from "../../components/Notice";
import { Page } from "../../components/Page";
import { Skeleton } from "../../components/Skeleton";
import { useI18n } from "../../i18n/i18n";
import { formatBytes } from "../../lib/bytes";
import { switchOn } from "../../lib/switches";
import { showToast } from "../../lib/toasts";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import {
  fetchPreviewPanels,
  type PanelOutcome,
  previewReport,
  REPORTS_KEY,
  type Report,
  type ReportInput,
  reportQuery,
  sendTest,
  statusOffers,
} from "./api";
import { storedInput } from "./model";
import { codeText, reportErrorText } from "./reasons";
import { keptDraft, ReportPageFrame, useKeptDraftGuard } from "./reportPage";
import { ReportsFrame, useReports, useReportTime } from "./shared";
import "./reportPreview.css";

/**
 * The preview of a report as a page (board Redesign089, frame 6, D4): the PDF on the page in the
 * browser's own viewer, the files next to it with their size against the largest mail, what each
 * panel brings into the report where the server says so (D5), and "Nur an mich senden" where the
 * server offers it (D6). It draws the state in the form, unsaved changes included, with the data
 * of now and the person's own rights; nothing is sent or stored. Behind the reports switch.
 */
export function ReportPreviewPage() {
  const { reportId } = useParams({ from: "/_app/reports/$reportId/preview" });
  const { t } = useI18n();
  useDocumentTitle("reports.preview");
  const { orgId } = useReports();
  const report = useQuery({ ...reportQuery(orgId, reportId), enabled: orgId !== "" });
  const leave = useKeptDraftGuard(reportId);
  if (!switchOn("reports")) {
    return <Navigate to="/reports/$reportId" params={{ reportId }} replace />;
  }
  if (report.isPending) {
    return <Skeleton lines={4} />;
  }
  if (report.isError) {
    return (
      <Page title={t("reports.title")}>
        <EmptyState icon="alert" title={t("reports.notFound")}>
          {reportErrorText(t, report.error)}
        </EmptyState>
      </Page>
    );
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
  if (!switchOn("reports")) {
    return <Navigate to="/reports/new" replace />;
  }
  const title = t("reports.preview");
  return (
    <ReportsFrame
      title={title}
      crumbs={[
        { label: t("reports.title"), link: { to: "/reports" } },
        { label: t("reports.new"), link: { to: "/reports/new" } },
        { label: title },
      ]}
      actions={
        <Link to="/reports/new" className={buttonClass({})}>
          {t("reports.previewPage.back")}
        </Link>
      }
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
  const preview = useQuery({
    queryKey: [REPORTS_KEY, orgId, "preview", input],
    queryFn: ({ signal }) => previewReport(orgId, { ...input, name }, signal),
    // Drawn once per visit and on "Neu rendern": a preview costs a run's worth of queries. It
    // stays while the person looks at another tab of the report.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 5 * 60_000,
    retry: false,
    enabled: orgId !== "",
  });
  const outcome = useQuery({
    queryKey: [REPORTS_KEY, orgId, "preview-panels", input],
    queryFn: ({ signal }) => fetchPreviewPanels(orgId, input, signal),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    enabled: orgId !== "" && statusOffers(status, "panelOutcome"),
  });
  const test = useMutation({
    mutationFn: () => sendTest(orgId, stored?.id ?? ""),
    onSuccess: async () => {
      showToast({ message: t("reports.previewPage.testQueued") });
      await queryClient.invalidateQueries({ queryKey: [REPORTS_KEY, orgId, "runs"] });
    },
    onError: (error) => showToast({ message: reportErrorText(t, error), error: true }),
  });
  const file = preview.data;
  // The address of the file for the viewer and "Öffnen"; given back when the page goes.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (file === undefined) return;
    // Typed as a PDF, so the browser shows it instead of saving it.
    const created = URL.createObjectURL(new Blob([file.blob], { type: "application/pdf" }));
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [file]);
  const maxBytes = status?.limits.maxAttachmentBytes;
  const tooLarge = file !== undefined && maxBytes !== undefined && file.blob.size > maxBytes;
  const withCsv = input.formats.includes("csv");
  const redraw = () =>
    void queryClient.refetchQueries({ queryKey: [REPORTS_KEY, orgId, "preview", input] });
  const offersTest =
    stored !== undefined && canWrite && manages(stored) && statusOffers(status, "testRun");

  return (
    <div className="report-preview-page">
      {changed ? <Notice>{t("reports.previewPage.changed")}</Notice> : null}
      {preview.isSuccess ? (
        <p className="report-preview-page__status">
          <span>{t("reports.previewPage.drawn", { time: time.clock(preview.dataUpdatedAt) })}</span>
          <Button size="small" onClick={redraw}>
            {t("reports.previewPage.redraw")}
          </Button>
        </p>
      ) : null}
      {tooLarge && maxBytes !== undefined && file !== undefined ? (
        <Notice tone="warning">
          {t("reports.previewPage.tooLarge", {
            size: formatBytes(file.blob.size, language),
            max: formatBytes(maxBytes, language),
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
        <div className="report-preview-page__document" aria-busy={preview.isPending || undefined}>
          {preview.isPending ? (
            <div className="report-preview-page__pending" role="status">
              <p className="report-preview-page__pending-title">{t("reports.preview.loading")}</p>
              <p>{t("reports.previewPage.pendingHint")}</p>
            </div>
          ) : url === null ? null : (
            // The browser's own PDF viewer; where it embeds none (phones), "Öffnen" in the side.
            <iframe className="report-preview-page__frame" src={url} title={name} />
          )}
        </div>
        <aside className="report-preview-page__side" aria-label={t("reports.previewPage.files")}>
          <Card title={t("reports.previewPage.files")} titleAs="h2" padded>
            {file === undefined || url === null ? (
              <p className="report-preview-page__muted">
                {preview.isPending ? t("common.loading") : "–"}
              </p>
            ) : (
              <>
                <ul className="report-preview-page__files">
                  <li>
                    <span className="report-file__mark" aria-hidden="true">
                      PDF
                    </span>
                    <span className="report-preview-page__file">
                      <span className="report-preview-page__name" title={file.filename}>
                        {file.filename}
                      </span>
                      <span className="report-preview-page__muted">
                        {maxBytes === undefined
                          ? formatBytes(file.blob.size, language)
                          : t("reports.preview.size", {
                              size: formatBytes(file.blob.size, language),
                              max: formatBytes(maxBytes, language),
                            })}
                      </span>
                    </span>
                  </li>
                </ul>
                {withCsv ? (
                  <p className="report-preview-page__muted">{t("reports.previewPage.csvAtRun")}</p>
                ) : null}
                <div className="report-preview-page__actions">
                  <a className={buttonClass({})} href={url} target="_blank" rel="noreferrer">
                    {t("reports.preview.open")}
                  </a>
                  <Button onClick={() => saveFile(file)}>{t("reports.preview.download")}</Button>
                </div>
              </>
            )}
          </Card>
          {outcome.isSuccess ? <PanelOutcomes panels={outcome.data} /> : null}
          {offersTest ? (
            <Button
              aria-disabled={test.isPending || undefined}
              onClick={() => !test.isPending && test.mutate()}
            >
              {t("reports.previewPage.testRun")}
            </Button>
          ) : null}
          <p className="report-preview-page__muted">{t("reports.previewPage.note")}</p>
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
                panel.csv
                  ? t("reports.previewPage.asCsv")
                  : panel.reason === null
                    ? null
                    : t("reports.previewPage.noCsv", {
                        reason: codeText(t, { code: panel.reason, message: "" }),
                      }),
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
