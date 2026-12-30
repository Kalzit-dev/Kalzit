import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "../../../components/Card";
import { EmptyState } from "../../../components/EmptyState";
import { Select } from "../../../components/Select";
import { SettingRow, SettingRows } from "../../../components/SettingRow";
import { Switch } from "../../../components/Switch";
import { useI18n } from "../../../i18n/i18n";
import { formatBytes } from "../../../lib/bytes";
import { showErrorToast, showToast } from "../../../lib/toasts";
import { LoadState } from "../../admin/components/Section";
import { errorText } from "../../admin/errors";
import { errorReason, reasonText } from "../../datasources/reasons";
import { useSettingsAccess } from "../../settings/SettingsLayout";
import {
  APP_ROLES,
  APPS_KEY,
  type AppRole,
  type AppSetting,
  appInitials,
  appSettingsKey,
  listAppSettings,
  updateAppSetting,
} from "./api";
import "./apps.css";

/**
 * Verwaltung > Apps (board Settings075.dc.html, frame 11): an organization's admins block an app
 * for their organization or give it only to a role and up. Both apply at once, with undo. Pages
 * an app keeps for admins stay theirs whatever is chosen here.
 */
export function OrgAppsSection() {
  const { t } = useI18n();
  const orgId = useSettingsAccess().orgId ?? "";
  const list = useQuery({
    queryKey: appSettingsKey(orgId),
    queryFn: () => listAppSettings(orgId),
    enabled: orgId !== "",
  });
  if (list.data === undefined) {
    return <LoadState error={list.error} onRetry={() => void list.refetch()} />;
  }
  if (list.data.length === 0) {
    return (
      <Card padded>
        <EmptyState icon="plugin" title={t("apps.none")}>
          {t("apps.noneText")}
        </EmptyState>
      </Card>
    );
  }
  return (
    <>
      {list.data.map((app) => (
        <AppCard key={app.id} orgId={orgId} app={app} />
      ))}
    </>
  );
}

function AppCard({ orgId, app }: { orgId: string; app: AppSetting }) {
  const { t, language } = useI18n();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (input: { patch: { minRole?: AppRole; blocked?: boolean }; undo: boolean }) =>
      updateAppSetting(orgId, app.id, input.patch),
    onSuccess: async (_, { patch, undo }) => {
      // The sidebar's "Apps" follows: a blocked app leaves it at once.
      await queryClient.invalidateQueries({ queryKey: [APPS_KEY, orgId] });
      const before = {
        ...(patch.blocked === undefined ? {} : { blocked: app.blocked }),
        ...(patch.minRole === undefined ? {} : { minRole: app.minRole }),
      };
      const message =
        patch.blocked === undefined
          ? t("apps.roleSet", {
              name: app.name,
              role: t(`admin.role.${patch.minRole ?? "viewer"}`),
            })
          : t(patch.blocked ? "apps.blockedNow" : "apps.unblocked", { name: app.name });
      showToast(
        undo ? { message } : { message, undo: () => change.mutate({ patch: before, undo: true }) },
      );
    },
    onError: (error) => {
      const reason = errorReason(error);
      showErrorToast(
        (reason === undefined ? undefined : reasonText(t, reason)) ?? errorText(t, error),
      );
    },
  });
  return (
    <Card aria-label={app.name}>
      <div className="app-setting__head">
        <span className="app-mark" aria-hidden="true">
          {appInitials(app.name)}
        </span>
        <div>
          <h3 className="app-setting__name">{app.name}</h3>
          <p className="app-setting__sub">
            {t("apps.storageUsed", { size: formatBytes(app.usedBytes, language) })}
          </p>
        </div>
      </div>
      <div className="app-setting__rows">
        <SettingRows>
          <SettingRow label={t("apps.block")} help={t("apps.blockHint")}>
            <Switch
              checked={app.blocked}
              aria-disabled={change.isPending}
              onChange={(event) =>
                change.mutate({ patch: { blocked: event.currentTarget.checked }, undo: false })
              }
            />
          </SettingRow>
          <SettingRow label={t("apps.who")} help={t("apps.whoHint")} width="field">
            <Select
              value={app.minRole}
              disabled={app.blocked || change.isPending}
              onChange={(role) =>
                change.mutate({ patch: { minRole: role as AppRole }, undo: false })
              }
            >
              {APP_ROLES.map((role) => (
                <option key={role} value={role}>
                  {t("apps.roleUp", { role: t(`admin.role.${role}`) })}
                </option>
              ))}
            </Select>
          </SettingRow>
        </SettingRows>
      </div>
    </Card>
  );
}
