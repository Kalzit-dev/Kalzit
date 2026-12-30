import { Dialog } from "../../components/Dialog";
import { useI18n } from "../../i18n/i18n";
import { zoneOption } from "../../lib/timeSettings";
import type { Dashboard } from "./api";
import { BROWSER_ZONE } from "./model";
import "./ui/shared.css";
import "./toolbar.css";
import { dateTimeFormat } from "../../lib/regionalFormat";

/** What the rail's Info shows: where the dashboard lies, its version and its time options. */
export function DashboardInfo({
  dashboard,
  folder,
  onClose,
}: {
  dashboard: Dashboard;
  /** The folder's path, as far as it is known and the caller may see it. */
  folder: string | undefined;
  onClose: () => void;
}) {
  const { t, dateLocale, timeZone } = useI18n();
  const model = dashboard.model;
  const saved = dateTimeFormat(dateLocale, {
    dateStyle: "medium",
    timeStyle: "short",
    ...zoneOption(timeZone),
  }).format(dashboard.updatedAt);
  const zone =
    model.timeZone === undefined
      ? t("toolbar.info.zoneViewer")
      : model.timeZone === BROWSER_ZONE
        ? t("toolbar.settings.timeZoneBrowser", {
            zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          })
        : model.timeZone;
  const rows: [string, string][] = [
    [t("toolbar.info.folder"), folder ?? t("toolbar.info.noFolder")],
    [t("toolbar.info.version"), String(dashboard.version)],
    [
      t("toolbar.info.updated"),
      // A phone's list may leave the name out, so it stands here.
      dashboard.updatedByName == null
        ? saved
        : `${saved} · ${t("dashboards.updatedBy", { name: dashboard.updatedByName })}`,
    ],
    [t("toolbar.info.panels"), String(model.panels.length)],
    [
      t("toolbar.info.tags"),
      (model.tags ?? []).length === 0 ? t("toolbar.info.noTags") : (model.tags ?? []).join(", "),
    ],
    [t("toolbar.info.timeZone"), zone],
  ];
  return (
    <Dialog title={t("toolbar.info.title")} onClose={onClose} size="small">
      <dl className="dash-info">
        {rows.map(([term, value]) => (
          <div key={term} className="dash-info__row">
            <dt className="dash-info__term">{term}</dt>
            <dd className="dash-info__value">{value}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
