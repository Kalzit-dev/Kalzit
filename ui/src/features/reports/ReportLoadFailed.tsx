import { Breadcrumbs } from "../../components/Breadcrumbs";
import { EmptyState } from "../../components/EmptyState";
import { Page } from "../../components/Page";
import { useI18n } from "../../i18n/i18n";
import { isMissing, type LoadFailure } from "../../lib/loadFailure";
import { reportErrorText } from "./reasons";

/**
 * In place of a page of one report: the report is gone or closed to the person, or could not be
 * loaded. The way back to the reports stays.
 */
export function ReportLoadFailed({ title, failure }: { title: string; failure: LoadFailure }) {
  const { t } = useI18n();
  const missing = isMissing(failure.error);
  const shown = missing ? t("reports.notFound") : title;
  return (
    <Page title={t("reports.title")}>
      <Breadcrumbs
        crumbs={[{ label: t("reports.title"), link: { to: "/reports" } }, { label: shown }]}
      />
      <EmptyState
        icon="alert"
        title={shown}
        action={missing ? undefined : { label: t("common.retry"), onClick: failure.retry }}
      >
        {failure.error === null ? t("common.loading") : reportErrorText(t, failure.error)}
      </EmptyState>
    </Page>
  );
}
