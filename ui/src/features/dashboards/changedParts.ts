import type { Translate } from "../../i18n/i18n";
import { diffModels } from "./diff";
import type { DashboardModel } from "./model";

/**
 * What on screen would become the dashboard's default on save, by name: the time range and the
 * variables' values. Changing them alone changes nothing in the draft.
 */
export function changedDefaults(t: Translate, range: boolean, values: boolean): string[] {
  return [
    ...(range ? [t("dashboards.time.title")] : []),
    ...(values ? [t("dashboards.variables.current")] : []),
  ];
}

/**
 * What of the dashboard is changed, by name, for the bar that saves it on a phone: the panels by
 * their titles, everything else (title, time range, variables, rows, the folder) as its settings.
 */
export function changedParts(
  t: Translate,
  before: DashboardModel,
  after: DashboardModel,
  folderChanged: boolean,
): string[] {
  const names = new Set<string>();
  let settings = folderChanged;
  for (const change of diffModels(before, after)) {
    if (
      change.kind === "panelAdded" ||
      change.kind === "panelRemoved" ||
      change.kind === "panelChanged" ||
      change.kind === "panelMoved"
    ) {
      names.add(change.title === "" ? t("dashboards.panel.untitled") : change.title);
    } else {
      settings = true;
    }
  }
  // Something is changed that the comparison has no line for: it still counts as one.
  if (settings || names.size === 0) {
    names.add(t("dashboards.settings"));
  }
  return [...names];
}
