import { Button } from "../../components/Button";
import { SettingCard, SettingRow } from "../../components/SettingRow";
import { useI18n } from "../../i18n/i18n";
import { adminKeys, listOrgs, MAX_PAGE_SIZE } from "../admin/api";
import { usePagedList } from "../admin/components/lists";
import { LoadState } from "../admin/components/Section";
import { RegistrySettingRow } from "./rows";
import { useFoundRow } from "./SectionPage";
import { PlainRow, RowsConflict, useServerRows } from "./serverRows";

/**
 * Verwaltung > Regeln für Konten (board Access084, "Mehr Einstellungen"): the organization and
 * role every new account joins when no other rule places it (RG-38), who creates organizations
 * (only server admins, fixed in this version, RG-39 and D10), and the trash period of deleted
 * organizations. Every change applies at once, with undo.
 */
export function AccountRulesSection() {
  const { t } = useI18n();
  const { settings, changes, byKey } = useServerRows();
  const found = useFoundRow();
  // Every organization, page by page: "Load more" below the row loads the next page.
  const orgs = usePagedList([...adminKeys.orgs, "picker"], (cursor) =>
    listOrgs(cursor, MAX_PAGE_SIZE),
  );
  if (settings.data === undefined) {
    return <LoadState error={settings.error} onRetry={() => void settings.refetch()} />;
  }
  const orgSetting = byKey.get("accounts.default_org");
  const roleSetting = byKey.get("accounts.default_role");
  const loaded = (orgs.items ?? []).map((org) => ({ value: org.id, label: org.name }));
  const current = typeof orgSetting?.value === "string" ? orgSetting.value : "";
  // The chosen organization stays a choice before its page is loaded.
  const chosen =
    current === "" || loaded.some((choice) => choice.value === current)
      ? []
      : [{ value: current, label: current }];
  return (
    <SettingCard>
      {orgSetting === undefined ? null : (
        <RegistrySettingRow
          setting={orgSetting}
          rowId={orgSetting.key}
          changes={changes}
          canWrite
          inheritable={false}
          found={found === orgSetting.key}
          choices={[{ value: "", label: t("settings.accountRules.noOrg") }, ...loaded, ...chosen]}
        />
      )}
      {orgSetting === undefined ? null : orgs.query.error !== null ? (
        <LoadState error={orgs.query.error} onRetry={() => void orgs.query.refetch()} />
      ) : orgs.hasMore ? (
        <Button
          variant="link"
          aria-disabled={orgs.loadingMore}
          onClick={() => {
            if (!orgs.loadingMore) {
              orgs.loadMore();
            }
          }}
        >
          {t("settings.accountRules.moreOrgs")}
        </Button>
      ) : null}
      {roleSetting === undefined || orgSetting?.value === "" ? null : (
        <RegistrySettingRow
          setting={roleSetting}
          rowId={roleSetting.key}
          changes={changes}
          canWrite
          inheritable={false}
          found={found === roleSetting.key}
          choices={(["viewer", "editor"] as const).map((role) => ({
            value: role,
            label: t(`admin.role.${role}`),
          }))}
        />
      )}
      <SettingRow
        id="orgs.create"
        label={t("settings.accountRules.createTitle")}
        help={t("settings.accountRules.createText")}
        note={t("settings.accountRules.fixed")}
        found={found === "orgs.create"}
      >
        {({ "aria-labelledby": labelledby }) => (
          <output className="settings-value" aria-labelledby={labelledby}>
            {t("settings.accountRules.createValue")}
          </output>
        )}
      </SettingRow>
      <PlainRow setting={byKey.get("orgs.trash_retention_days")} changes={changes} />
      <RowsConflict changes={changes} />
    </SettingCard>
  );
}
