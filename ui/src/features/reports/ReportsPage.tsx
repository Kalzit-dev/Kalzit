import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { appRoute } from "../../app/baseRoutes";
import { Button, buttonClass } from "../../components/Button";
import { useRowContextMenu } from "../../components/ContextMenu";
import { ConfirmDialog, Dialog } from "../../components/Dialog";
import { FieldError } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { Notice } from "../../components/Notice";
import { PageActions } from "../../components/Page";
import type { ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { browserZone } from "../../lib/timeSettings";
import { showToast } from "../../lib/toasts";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import {
  deleteReport,
  REPORTS_KEY,
  type Report,
  reportsQuery,
  sendNow,
  setLatestPaused,
} from "./api";
import { reachable } from "./model";
import { FullNote, hasListProblem, ReportList } from "./ReportList";
import { useTakeover } from "./ReportTakeover";
import { reportErrorText } from "./reasons";
import { REPORT_FILTERS, type ReportFilter, type ReportsSearch } from "./routes";
import { ReportsFrame, useReports } from "./shared";
import "../admin/admin.css";
import "../alerting/alerting.css";
import "./reports.css";

type Filter = ReportFilter | "all";
const FILTERS: readonly Filter[] = ["all", ...REPORT_FILTERS];

/**
 * "Berichte" (board Redesign089, frame 3): the reports of the organization with what they send,
 * when and to whom, the state as a word by the name and a problem's reason in the row. The row
 * menu holds the actions.
 */
export function ReportsPage() {
  const { t, timeZone } = useI18n();
  useDocumentTitle("reports.title");
  const search = useSearch({ from: "/_app/reports" }) as ReportsSearch;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { me } = appRoute.useRouteContext();
  const { orgId, permissions, status, canWrite, manages } = useReports();
  const readable = permissions.has("reports:read");
  const reports = useQuery({ ...reportsQuery(orgId), enabled: readable && orgId !== "" });
  const [text, setText] = useState("");
  const [deleting, setDeleting] = useState<Report | null>(null);
  const [sending, setSending] = useState<Report | null>(null);
  const filter: Filter = search.filter ?? "all";
  const refresh = () => queryClient.invalidateQueries({ queryKey: [REPORTS_KEY, orgId] });

  const remove = useMutation({
    mutationFn: (report: Report) => deleteReport(orgId, report.id),
    onSuccess: async (_, report) => {
      setDeleting(null);
      showToast({ message: t("reports.deleted", { name: report.name }) });
      await refresh();
    },
  });
  const send = useMutation({
    mutationFn: (report: Report) => sendNow(orgId, report.id),
    onSuccess: async (_, report) => {
      setSending(null);
      showToast({ message: t("reports.queued", { name: report.name }) });
      await refresh();
    },
  });
  const pause = useMutation({
    mutationFn: ({ report, paused }: { report: Report; paused: boolean }) =>
      setLatestPaused(orgId, report, paused),
    onSuccess: async (saved) => {
      showToast({
        message: t(saved.paused ? "reports.paused" : "reports.resumed", { name: saved.name }),
      });
      await refresh();
    },
    onError: async (error) => {
      showToast({ message: reportErrorText(t, error), error: true });
      // The list may be behind what the server has: read it again, so the next try can work.
      await refresh();
    },
  });

  const all = reports.data ?? [];
  // The list also counts runs that went through only in part (board Redesign089, frame 3).
  const matches = (report: Report, f: Filter) =>
    f === "all" || (f === "mine" ? report.ownerId === me.id : hasListProblem(report));
  const needle = text.trim().toLowerCase();
  const onDashboard = all.filter(
    (report) => search.dashboard === undefined || report.dashboardId === search.dashboard,
  );
  const shown = onDashboard.filter(
    (report) =>
      matches(report, filter) &&
      (needle === "" ||
        report.name.toLowerCase().includes(needle) ||
        report.dashboardTitle.toLowerCase().includes(needle)),
  );
  const full = status !== undefined && status.reports >= status.limits.maxReportsPerOrg;
  const sendBlocked = status === undefined || !status.enabled || !status.mailConfigured;

  const add = canWrite ? (
    full ? (
      <Button variant="primary" aria-disabled="true">
        <Icon name="plus" />
        {t("reports.new")}
      </Button>
    ) : (
      <Link to="/reports/new" search={{}} className={buttonClass({ variant: "primary" })}>
        <Icon name="plus" />
        {t("reports.new")}
      </Link>
    )
  ) : null;
  const frame = {
    title: t("reports.title"),
    lead: t("reports.lead"),
    crumbs: [{ label: t("reports.title") }],
    actions: add === null ? null : <PageActions>{add}</PageActions>,
  };

  const reportEntries = useReportMenuEntries();
  const takeover = useTakeover();
  const propsOf = (report: Report): ReportMenuProps => ({
    report,
    canWrite,
    owns: manages(report),
    sendBlocked,
    full,
    onPause: (paused) => pause.mutate({ report, paused }),
    onSend: () => setSending(report),
    onDelete: () => setDeleting(report),
  });
  // A row's "…" on a right click, a long press or the menu key (board ContextMenus086, frame 6).
  const rowMenu = useRowContextMenu((id) => {
    const report = shown.find((each) => each.id === id);
    return report === undefined
      ? null
      : { title: report.name, entries: reportEntries(propsOf(report)) };
  });

  const dialogs = (
    <>
      <ConfirmDialog
        open={deleting !== null}
        title={t("reports.delete.title", { name: deleting?.name ?? "" })}
        confirmLabel={t("admin.common.delete")}
        busy={remove.isPending}
        error={remove.isError ? reportErrorText(t, remove.error) : null}
        onConfirm={() => deleting !== null && remove.mutate(deleting)}
        onCancel={() => {
          setDeleting(null);
          remove.reset();
        }}
      >
        <p>{t("reports.delete.text")}</p>
      </ConfirmDialog>
      <SendDialog
        report={sending}
        busy={send.isPending}
        error={send.isError ? reportErrorText(t, send.error) : null}
        onConfirm={() => sending !== null && send.mutate(sending)}
        onClose={() => {
          setSending(null);
          send.reset();
        }}
      />
    </>
  );

  return (
    <ReportsFrame {...frame} width="full">
      <ReportList
        load={{
          pending: reports.isPending && readable,
          error:
            reports.isError && reports.data === undefined
              ? reportErrorText(t, reports.error)
              : null,
          retry: () => void reports.refetch(),
        }}
        total={onDashboard.length}
        shown={shown}
        filters={FILTERS}
        filter={filter}
        count={(f) => onDashboard.filter((report) => matches(report, f)).length}
        onFilter={(f) =>
          void navigate({
            to: "/reports",
            search: { ...search, filter: f === "all" ? undefined : f },
          })
        }
        text={text}
        onText={setText}
        zone={timeZone ?? browserZone()}
        dashboardNote={
          search.dashboard === undefined ? null : (
            <Notice>
              {onDashboard[0] === undefined
                ? null
                : `${t("reports.onDashboard", { name: onDashboard[0].dashboardTitle })} `}
              <Link to="/reports" search={{ ...search, dashboard: undefined }}>
                {t("reports.allReports")}
              </Link>
            </Notice>
          )
        }
        fullNote={full && canWrite ? <FullNote max={status?.limits.maxReportsPerOrg ?? 0} /> : null}
        add={add}
        meId={me.id}
        canWrite={canWrite}
        full={full}
        entries={(report) => reportEntries(propsOf(report))}
        rowMenu={rowMenu}
        menuLabel={(report) => t("reports.menu.label", { name: report.name })}
        takeover={(report) => (takeover.can(report) ? () => takeover.start(report) : undefined)}
      />
      {dialogs}
      {takeover.dialog}
    </ReportsFrame>
  );
}

/**
 * Asks before a report goes out now: it reaches every recipient, not only the person asking.
 * Focus starts on Cancel, so Enter does not send.
 */
export function SendDialog({
  report,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  report: Report | null;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const textId = useId();
  return (
    <Dialog
      open={report !== null}
      title={t("reports.send.title", { name: report?.name ?? "" })}
      onClose={onClose}
      initialFocus={cancelRef}
      describedBy={textId}
      footer={
        <>
          <Button ref={cancelRef} onClick={onClose}>
            {t("admin.common.cancel")}
          </Button>
          <Button
            variant="primary"
            aria-disabled={busy || undefined}
            onClick={() => !busy && onConfirm()}
          >
            {t("reports.menu.send")}
          </Button>
        </>
      }
    >
      <p id={textId}>
        {t("reports.send.text", { count: report?.recipients.filter(reachable).length ?? 0 })}
      </p>
      {error === null ? null : <FieldError>{error}</FieldError>}
    </Dialog>
  );
}

interface ReportMenuProps {
  report: Report;
  canWrite: boolean;
  /** The person created the report or is an organization admin: may change, send and delete it. */
  owns: boolean;
  sendBlocked: boolean;
  /** The organization has as many reports as it may: no copy; the note over the list says why. */
  full: boolean;
  onPause: (paused: boolean) => void;
  onSend: () => void;
  onDelete: () => void;
}

/** The entries of a report's menu: its "…" and its context menu show the same. */
function useReportMenuEntries() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return ({
    report,
    canWrite,
    owns,
    sendBlocked,
    full,
    onPause,
    onSend,
    onDelete,
  }: ReportMenuProps): ToolbarMenuEntry[] => {
    const open = () => void navigate({ to: "/reports/$reportId", params: { reportId: report.id } });
    const entries: ToolbarMenuEntry[] = [
      owns
        ? { key: "edit", label: t("reports.menu.edit"), icon: "edit", onSelect: open }
        : { key: "open", label: t("reports.menu.open"), icon: "eye", onSelect: open },
      {
        key: "runs",
        label: t("reports.tab.runs"),
        icon: "history",
        onSelect: () =>
          void navigate({ to: "/reports/$reportId/runs", params: { reportId: report.id } }),
      },
    ];
    // Anyone who writes reports may stop one; starting, sending and deleting are its creator's.
    if (canWrite && (owns || !report.paused)) {
      entries.push({
        key: "pause",
        label: t(report.paused ? "reports.menu.resume" : "reports.menu.pause"),
        onSelect: () => onPause(!report.paused),
      });
    }
    if (owns) {
      entries.push({
        key: "send",
        label: t("reports.menu.send"),
        disabled: sendBlocked,
        onSelect: onSend,
      });
    }
    if (canWrite) {
      entries.push({
        key: "copy",
        label: t("reports.menu.copy"),
        icon: "copy",
        disabled: full,
        onSelect: () => void navigate({ to: "/reports/new", search: { copy: report.id } }),
      });
    }
    entries.push({
      key: "dashboard",
      label: t("reports.menu.dashboard"),
      icon: "dashboards",
      onSelect: () =>
        void navigate({
          to: "/dashboards/$dashboardId",
          params: { dashboardId: report.dashboardId },
          search: {},
        }),
    });
    if (owns) {
      entries.push(
        { kind: "separator", key: "sep" },
        {
          key: "delete",
          label: t("admin.common.delete"),
          icon: "trash",
          danger: true,
          onSelect: onDelete,
        },
      );
    }
    return entries;
  };
}
