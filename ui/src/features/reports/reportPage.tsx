import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useState } from "react";
import { appRoute } from "../../app/baseRoutes";
import { Button, buttonClass } from "../../components/Button";
import { ConfirmDialog } from "../../components/Dialog";
import { Hint } from "../../components/Hint";
import { Notice } from "../../components/Notice";
import { PageActions } from "../../components/Page";
import { NavTabs, TAB_CLASS } from "../../components/Tabs";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { showToast } from "../../lib/toasts";
import { unsavedText, useLeaveGuard } from "../../shell/useLeaveGuard";
import {
  deleteReport,
  REPORTS_KEY,
  type Report,
  type ReportInput,
  sendNow,
  setLatestPaused,
} from "./api";
import type { ReportDraft } from "./model";
import { SendDialog } from "./ReportsPage";
import { useTakeover } from "./ReportTakeover";
import { codeText, reportErrorText } from "./reasons";
import { ReportsFrame, useReports, useReportTime } from "./shared";
import "./reportEditor.css";

/**
 * The frame of one report's three pages when the reports switch is on (board Redesign089,
 * frames 4, 6, 7 and 8): the header with what acts at once ("Jetzt senden", and under "Mehr"
 * pause, duplicate, open the dashboard, delete), the tabs Einstellungen, Vorschau, Läufe, and
 * the notices that say why a report does not run, on all three tabs.
 */

// ---- the draft across the report's tabs --------------------------------------------------------

/**
 * Unsaved changes of a report's settings, kept while the person looks at its preview or its runs:
 * the preview draws the state in the form (frame 6), and coming back to the settings finds the
 * changes still there. Only for this page view; a reload or leaving the report asks first and
 * then lets them go.
 */
export interface KeptDraft {
  draft: ReportDraft;
  /** How many parts of the form are changed, for the question before leaving. */
  parts: number;
  /** The draft as the server takes it, for the preview. */
  input: ReportInput;
}

const drafts = new Map<string, KeptDraft>();

export function keptDraft(reportId: string): KeptDraft | undefined {
  return drafts.get(reportId);
}

export function keepDraft(reportId: string, kept: KeptDraft | null): void {
  if (kept === null || kept.parts === 0) drafts.delete(reportId);
  else drafts.set(reportId, kept);
}

/** Whether an address is one of the pages of this report (or of the new one). */
function insideReport(reportId: string, path: string): boolean {
  const base = `/reports/${reportId}`;
  return path.endsWith(base) || path.endsWith(`${base}/preview`) || path.endsWith(`${base}/runs`);
}

/** Moving between the tabs of the same report keeps the changes; any other move asks. */
export function staysOnReport(reportId: string) {
  return (current: string, next: string) =>
    current === next || (insideReport(reportId, current) && insideReport(reportId, next));
}

/**
 * Lets the kept changes go when the person leaves the report (after the question): the next
 * visit starts from the saved state. The router has the new address when the page goes away.
 */
export function useDropDraftOnLeave(reportId: string | null): void {
  const router = useRouter();
  useEffect(
    () => () => {
      if (reportId !== null && !insideReport(reportId, router.latestLocation.pathname)) {
        keepDraft(reportId, null);
      }
    },
    [reportId, router],
  );
}

/**
 * The question before leaving a report with changes kept for it, on its preview and runs pages:
 * leaving drops them.
 */
export function useKeptDraftGuard(reportId: string): ReactNode {
  const { t } = useI18n();
  const kept = keptDraft(reportId);
  const leave = useLeaveGuard(
    kept !== undefined,
    unsavedText(t, kept?.parts ?? 0),
    undefined,
    staysOnReport(reportId),
  );
  useDropDraftOnLeave(reportId);
  return leave.dialog;
}

/** The pages of one report as tabs that are pages (board Redesign089, frame 4). */
export function ReportPageTabs({ reportId }: { reportId: string }) {
  const { t } = useI18n();
  return (
    <NavTabs label={t("reports.tabs")}>
      <Link
        to="/reports/$reportId"
        params={{ reportId }}
        className={TAB_CLASS}
        activeOptions={{ exact: true, includeSearch: false }}
      >
        {t("reports.tab.settings")}
      </Link>
      <Link
        to="/reports/$reportId/preview"
        params={{ reportId }}
        className={TAB_CLASS}
        activeOptions={{ exact: true, includeSearch: false }}
      >
        {t("reports.preview")}
      </Link>
      <Link
        to="/reports/$reportId/runs"
        params={{ reportId }}
        className={TAB_CLASS}
        activeOptions={{ exact: true, includeSearch: false }}
      >
        {t("reports.tab.runs")}
      </Link>
    </NavTabs>
  );
}

/**
 * The notices under a report's header (board Redesign089, frame 8): what is going on, what
 * happens next by itself, and at most one button. Warning tint while the report does not run,
 * danger only for a failed run, neutral otherwise; never a frame or a bar.
 */
export function EditorNotices({
  stored,
  copiedFrom,
  paused,
  canWrite,
  owns,
  meId,
  full,
  max,
  onResume,
  onOnlyPdf,
  onTakeover,
}: {
  stored: Report | undefined;
  /** A new report that copies this suspended one. */
  copiedFrom?: Report | undefined;
  paused: boolean;
  canWrite: boolean;
  owns: boolean;
  meId: string;
  /** A new report while the organization has all it may. */
  full: boolean;
  max: number;
  onResume: () => void;
  onOnlyPdf?: (() => void) | undefined;
  /** "Übernehmen", where the server offers it and the person may take this report over. */
  onTakeover?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const time = useReportTime();
  const notices: ReactNode[] = [];
  if (full) {
    notices.push(
      <Notice key="full" tone="warning">
        {t("reports.reason.too_many", { max })} {t("reports.list.fullHint")}
      </Notice>,
    );
  }
  if (stored === undefined && copiedFrom !== undefined) {
    notices.push(
      <Notice
        key="copied"
        tone="warning"
        actions={
          <Link
            to="/reports/$reportId"
            params={{ reportId: copiedFrom.id }}
            className={buttonClass({ size: "small" })}
          >
            {t("reports.editor.copyOriginal")}
          </Link>
        }
      >
        {t("reports.editor.copyPaused", { name: copiedFrom.name })}
      </Notice>,
    );
  }
  if (stored === undefined) {
    return notices.length === 0 ? null : <div className="report-editor__notices">{notices}</div>;
  }
  const suspension = stored.suspended;
  if (suspension !== null) {
    const mine = stored.ownerId === meId;
    const reason = codeText(t, suspension);
    notices.push(
      <Notice
        key="suspended"
        tone="warning"
        actions={
          mine && suspension.code === "reports.creator_no_export" && onOnlyPdf !== undefined ? (
            <Button size="small" onClick={onOnlyPdf}>
              {t("reports.editor.onlyPdf")}
            </Button>
          ) : !mine && canWrite ? (
            <>
              {onTakeover === undefined ? null : (
                <Button size="small" variant="primary" onClick={onTakeover}>
                  {t("reports.takeover.action")}
                </Button>
              )}
              <Link
                to="/reports/new"
                search={{ copy: stored.id }}
                className={buttonClass({ size: "small" })}
              >
                {t("reports.list.copy")}
              </Link>
            </>
          ) : undefined
        }
      >
        {mine
          ? t("reports.editor.suspendedSince", {
              day: time.day(suspension.since),
              reason,
            })
          : t("reports.editor.suspendedOther", { reason })}{" "}
        {mine
          ? t("reports.list.resumes")
          : t(onTakeover === undefined ? "reports.editor.copyRuns" : "reports.editor.takeoverRuns")}
      </Notice>,
    );
  } else if (paused) {
    notices.push(
      <Notice
        key="paused"
        tone="warning"
        actions={
          canWrite && owns ? (
            <Button size="small" onClick={onResume}>
              {t("reports.menu.resume")}
            </Button>
          ) : undefined
        }
      >
        {t("reports.pausedNote")}
      </Notice>,
    );
  }
  const run = stored.lastRun;
  if (
    suspension === null &&
    run !== null &&
    (run.status === "failed" || run.status === "suspended")
  ) {
    notices.push(
      <Notice
        key="failed"
        tone="danger"
        actions={
          <Link
            to="/reports/$reportId/runs"
            params={{ reportId: stored.id }}
            search={{ run: run.id }}
            className={buttonClass({ size: "small" })}
          >
            {t("reports.list.viewRun")}
          </Link>
        }
      >
        {t("reports.editor.lastFailed", {
          reason: run.error === null ? t("reports.reason.internal") : codeText(t, run.error),
        })}
      </Notice>,
    );
  }
  if (!canWrite) {
    notices.push(<Notice key="read">{t("reports.readOnly")}</Notice>);
  } else if (!owns) {
    notices.push(
      <Notice key="read">
        {stored.ownerName === null
          ? t("reports.reason.not_owner")
          : t(paused ? "reports.rights.notOwnerPaused" : "reports.rights.notOwner", {
              name: stored.ownerName,
            })}
      </Notice>,
    );
  }
  return notices.length === 0 ? null : <div className="report-editor__notices">{notices}</div>;
}

/**
 * The frame of a stored report's page: header, tabs, notices and the dialogs of the header's
 * actions. `onPaused` hears of a pause or resume (the editor keeps the stored version for its
 * next save); `notices` come after the frame's own (the editor's conflict).
 */
export function ReportPageFrame({
  stored,
  paused: pausedOverride,
  version,
  onPaused,
  onLeave,
  onOnlyPdf,
  draftDashboardId,
  children,
}: {
  stored: Report;
  paused?: boolean | undefined;
  /** The stored version the editor last saw, so a pause does not undo its own save. */
  version?: number | undefined;
  onPaused?: ((saved: Report) => void) | undefined;
  /** Before the frame leaves the report on its own (after deleting it). */
  onLeave?: (() => void) | undefined;
  onOnlyPdf?: (() => void) | undefined;
  /** The dashboard the form has chosen, for "Dashboard öffnen". */
  draftDashboardId?: string | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const ids = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { me } = appRoute.useRouteContext();
  const { orgId, status, canWrite, manages } = useReports();
  const time = useReportTime(stored.timeZone);
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const takeover = useTakeover();
  const paused = pausedOverride ?? stored.paused;
  const owns = manages(stored);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [REPORTS_KEY, orgId] });
  const pause = useMutation({
    mutationFn: (next: boolean) =>
      setLatestPaused(orgId, { ...stored, paused, version: version ?? stored.version }, next),
    onSuccess: async (saved) => {
      onPaused?.(saved);
      showToast({
        message: t(saved.paused ? "reports.paused" : "reports.resumed", { name: saved.name }),
      });
      await refresh();
    },
    onError: async (error) => {
      showToast({ message: reportErrorText(t, error), error: true });
      await refresh();
    },
  });
  const send = useMutation({
    mutationFn: () => sendNow(orgId, stored.id),
    onSuccess: async () => {
      setSending(false);
      showToast({ message: t("reports.queued", { name: stored.name }) });
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteReport(orgId, stored.id),
    onSuccess: async () => {
      setDeleting(false);
      onLeave?.();
      keepDraft(stored.id, null);
      showToast({ message: t("reports.deleted", { name: stored.name }) });
      await refresh();
      void navigate({ to: "/reports", search: {} });
    },
  });

  const sendBlocked = status === undefined || !status.enabled || !status.mailConfigured;
  const sendDisabled = sendBlocked || paused || stored.suspended !== null;
  const lead =
    [
      stored.nextRunAt === null || paused || stored.suspended !== null
        ? null
        : t("reports.editor.next", { time: time.dayTime(stored.nextRunAt) }),
      stored.lastRun?.status === "ok" && stored.lastRun.finishedAt !== null
        ? t("reports.editor.lastSent", { time: time.dayTime(stored.lastRun.finishedAt) })
        : null,
      stored.ownerId === me.id
        ? null
        : t("reports.editor.runsAs", { name: stored.ownerName ?? t("reports.ownerGone") }),
    ]
      .filter((part) => part !== null)
      .join(" · ") || undefined;
  const dashboardId = draftDashboardId ?? stored.dashboardId;
  const more: ToolbarMenuEntry[] = [];
  if (canWrite && (owns || !paused)) {
    more.push({
      key: "pause",
      label: t(paused ? "reports.menu.resume" : "reports.menu.pause"),
      onSelect: () => !pause.isPending && pause.mutate(!paused),
    });
  }
  if (canWrite) {
    more.push({
      key: "copy",
      label: t("reports.menu.copy"),
      icon: "copy",
      onSelect: () => void navigate({ to: "/reports/new", search: { copy: stored.id } }),
    });
  }
  if (dashboardId !== "") {
    more.push({
      key: "dashboard",
      label: t("reports.menu.dashboard"),
      icon: "dashboards",
      onSelect: () =>
        void navigate({ to: "/dashboards/$dashboardId", params: { dashboardId }, search: {} }),
    });
  }
  if (owns) {
    more.push(
      { kind: "separator", key: "sep" },
      {
        key: "delete",
        label: t("admin.common.delete"),
        icon: "trash",
        danger: true,
        onSelect: () => setDeleting(true),
      },
    );
  }
  return (
    <ReportsFrame
      title={stored.name}
      {...(lead === undefined ? {} : { lead })}
      crumbs={[{ label: t("reports.title"), link: { to: "/reports" } }, { label: stored.name }]}
      actions={
        <PageActions>
          {owns ? (
            <Button
              aria-disabled={sendDisabled || undefined}
              aria-describedby={sendDisabled ? `${ids}-send-why` : undefined}
              onClick={() => !sendDisabled && setSending(true)}
            >
              {t("reports.menu.send")}
            </Button>
          ) : null}
          {more.length === 0 ? null : (
            <ToolbarMenu
              label={t("reports.editor.more")}
              icon="more"
              text={t("reports.editor.more")}
              appearance="button"
              entries={more}
            />
          )}
        </PageActions>
      }
    >
      <ReportPageTabs reportId={stored.id} />
      <EditorNotices
        stored={stored}
        paused={paused}
        canWrite={canWrite}
        owns={owns}
        meId={me.id}
        full={false}
        max={0}
        onResume={() => !pause.isPending && pause.mutate(false)}
        onOnlyPdf={onOnlyPdf}
        onTakeover={takeover.can(stored) ? () => takeover.start(stored) : undefined}
      />
      {/* Why "Send now" is off. A paused or suspended report says so in its notice above, so
          there the reason is only the button's description (aria-describedby reads hidden text;
          hidden, it takes no box). Reports switched off or no mail server: said on the page. */}
      {sendDisabled && owns ? (
        paused || stored.suspended !== null || status === undefined ? (
          <span hidden id={`${ids}-send-why`}>
            {t("reports.editor.sendNotRunning")}
          </span>
        ) : (
          <Hint id={`${ids}-send-why`}>
            {t(status.enabled ? "reports.reason.mail_not_configured" : "reports.reason.disabled")}
          </Hint>
        )
      ) : null}
      {children}
      <SendDialog
        report={sending ? stored : null}
        busy={send.isPending}
        error={send.isError ? reportErrorText(t, send.error) : null}
        onConfirm={() => send.mutate()}
        onClose={() => {
          setSending(false);
          send.reset();
        }}
      />
      <ConfirmDialog
        open={deleting}
        title={t("reports.delete.title", { name: stored.name })}
        confirmLabel={t("admin.common.delete")}
        busy={remove.isPending}
        error={remove.isError ? reportErrorText(t, remove.error) : null}
        onConfirm={() => remove.mutate()}
        onCancel={() => {
          setDeleting(false);
          remove.reset();
        }}
      >
        <p>{t("reports.delete.text")}</p>
      </ConfirmDialog>
      {takeover.dialog}
    </ReportsFrame>
  );
}
