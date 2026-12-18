import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { isApiError } from "../../api/client";
import { appRoute } from "../../app/baseRoutes";
import { ConfirmDialog } from "../../components/Dialog";
import { useI18n } from "../../i18n/i18n";
import { showToast } from "../../lib/toasts";
import { isReport, REPORTS_KEY, type Report, takeOverReport } from "./api";
import { reportErrorText } from "./reasons";
import { useReports } from "./shared";

/**
 * "Übernehmen" on a suspended report someone else created (board Redesign089, frame 8): the
 * person becomes its creator, so it runs with their rights again. Offered only where the server
 * says it answers the takeover, to people who may write reports; the server checks the rest
 * (read on the dashboard, the data sources it picks, data:export for CSV).
 */
export function useTakeover(): {
  can: (report: Report) => boolean;
  start: (report: Report) => void;
  dialog: ReactNode;
} {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { me } = appRoute.useRouteContext();
  const { orgId, status, canWrite } = useReports();
  const [report, setReport] = useState<Report | null>(null);
  const takeover = useMutation({
    mutationFn: (target: Report) => takeOverReport(orgId, target.id, target.version),
    onSuccess: async (answer) => {
      setReport(null);
      const name = answer.report.name;
      showToast({
        message:
          answer.recipientsRemoved === 0
            ? t("reports.takeover.done", { name })
            : t("reports.takeover.doneRemoved", { name, count: answer.recipientsRemoved }),
      });
      await queryClient.invalidateQueries({ queryKey: [REPORTS_KEY, orgId] });
    },
    onError: async (error) => {
      // Changed meanwhile: the dialog goes on with the report as it is now, so a second
      // confirmation names that version; one that can no longer be taken over closes it.
      if (isApiError(error, "version_conflict") && isReport(error.current)) {
        const current = error.current;
        if (can(current)) {
          setReport(current);
        } else {
          setReport(null);
          takeover.reset();
          showToast({ message: reportErrorText(t, error), error: true });
        }
      }
      await queryClient.invalidateQueries({ queryKey: [REPORTS_KEY, orgId] });
    },
  });
  function can(target: Report): boolean {
    return (
      status?.takeover === true && canWrite && target.suspended !== null && target.ownerId !== me.id
    );
  }
  const owner = report?.ownerName ?? t("reports.takeover.someone");
  const dialog =
    report === null ? null : (
      <ConfirmDialog
        title={t("reports.takeover.title", { name: report.name })}
        confirmLabel={t("reports.takeover.confirm")}
        busy={takeover.isPending}
        error={takeover.isError ? reportErrorText(t, takeover.error) : undefined}
        onConfirm={() => !takeover.isPending && takeover.mutate(report)}
        onCancel={() => {
          setReport(null);
          takeover.reset();
        }}
      >
        <p>{t("reports.takeover.intro", { owner })}</p>
        <ul>
          <li>{t("reports.takeover.rights")}</li>
          <li>{t(report.paused ? "reports.takeover.staysPaused" : "reports.takeover.runs")}</li>
          <li>{t("reports.takeover.recipients")}</li>
          <li>{t("reports.takeover.mail", { owner })}</li>
        </ul>
      </ConfirmDialog>
    );
  return {
    can,
    start: (target) => {
      takeover.reset();
      setReport(target);
    },
    dialog,
  };
}
