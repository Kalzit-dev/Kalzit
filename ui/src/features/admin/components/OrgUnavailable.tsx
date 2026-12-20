import { EmptyState } from "../../../components/EmptyState";
import { useI18n } from "../../../i18n/i18n";
import { useCurrentOrg } from "../../../org/useOrg";

/**
 * In place of a page that decides by the organization's permissions while its record did not
 * load (`useOrgLoadFailure`): one calm state with a way to ask again, instead of "No access" or
 * a detour to another page that the answer would undo a moment later.
 */
export function OrgUnavailable({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  const org = useCurrentOrg();
  return (
    <EmptyState
      icon="alert"
      title={t("admin.orgUnavailable.title")}
      action={{ label: t("common.retry"), onClick: onRetry }}
    >
      {t("admin.orgUnavailable.text", { org: org?.name ?? "" })}
    </EmptyState>
  );
}
