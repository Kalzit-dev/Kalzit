import { type DraftOwner, readKept, writeKept } from "../../lib/draftStorage";
import type { DashboardModel, PanelModel } from "./model";

export type { DraftOwner } from "../../lib/draftStorage";

/**
 * Unsaved work on one dashboard, kept in this tab's session storage so a reload (or the panel
 * editor's address opened again in the same tab) comes back to it: the draft, and the panel the
 * editor holds that is not in the draft yet. Kept per account, organization and dashboard, with
 * the version it was made on: a newer saved version does not drop it (heldDashboard.ts). How
 * long it stays, and who never sees it, is the same for every area (lib/draftStorage.ts).
 */
export interface KeptDraft {
  version: number;
  model: DashboardModel;
  /** The saved dashboard the draft was made on, of `version`; absent while nothing changed. */
  base?: DashboardModel | undefined;
  /** Edit mode was open with nothing changed: there is no work to miss. */
  unchanged?: boolean | undefined;
  /** The open editor: the panel's id, or `new` for one being added, and the panel as edited. */
  editor?: { key: string; panel: PanelModel } | undefined;
  /**
   * The editor was opened from the normal view: only `editor` is unsaved work, `model` is the
   * saved dashboard and no draft (board ContextMenus086, frame 11).
   */
  fromView?: boolean | undefined;
}

/** The draft kept for the dashboard; with `version`, only one made on that version. */
export function readDraft(
  owner: DraftOwner,
  dashboardId: string,
  version?: number,
): KeptDraft | null {
  try {
    const kept = readKept(owner, "dashboard", dashboardId) as Partial<KeptDraft> | null;
    if (
      kept === null ||
      typeof kept.version !== "number" ||
      (version !== undefined && kept.version !== version) ||
      !isModel(kept.model)
    ) {
      return null;
    }
    const editor =
      typeof kept.editor === "object" &&
      kept.editor !== null &&
      typeof kept.editor.key === "string" &&
      typeof kept.editor.panel === "object" &&
      kept.editor.panel !== null
        ? kept.editor
        : undefined;
    const made = { version: kept.version, model: kept.model, editor };
    if (kept.fromView === true && editor !== undefined) {
      return { ...made, fromView: true };
    }
    if (kept.unchanged === true) {
      return { ...made, unchanged: true };
    }
    return isModel(kept.base) ? { ...made, base: kept.base } : made;
  } catch {
    return null;
  }
}

function isModel(value: unknown): value is DashboardModel {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as Partial<DashboardModel>).panels)
  );
}

/** Keeps `draft` for the dashboard, or forgets it with `null`. False when it could not be kept. */
export function writeDraft(
  owner: DraftOwner,
  dashboardId: string,
  draft: KeptDraft | null,
): boolean {
  // No room for both: the draft matters more than what it was made on.
  const leaner = draft === null ? undefined : { ...draft, base: undefined };
  return writeKept(owner, "dashboard", dashboardId, draft, leaner);
}
