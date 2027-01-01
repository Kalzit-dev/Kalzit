import type { DashboardModel, PanelModel } from "./model";

/**
 * Unsaved work on one dashboard, kept in this tab's session storage so a reload (or the panel
 * editor's address opened again in the same tab) comes back to it: the draft, and the panel the
 * editor holds that is not in the draft yet. Kept per account, organization and dashboard, with
 * the version it was made on: a newer saved version does not drop it (heldDashboard.ts). Signing out forgets
 * every kept draft (`forgetDrafts`), so the next person in the tab never sees one. Only the few
 * latest drafts are kept. Storage can be missing or full; then nothing is kept, nothing breaks.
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

/** Whose draft it is: the account and organization it was made in. */
export interface DraftOwner {
  userId: string;
  orgId: string;
}

const PREFIX = "kalzit.draft.";
/** Drafts kept at most; the oldest go first. */
export const MAX_KEPT_DRAFTS = 5;

const key = (owner: DraftOwner, dashboardId: string) =>
  `${PREFIX}${owner.userId}.${owner.orgId}.${dashboardId}`;

interface Stored extends KeptDraft {
  userId: string;
  orgId: string;
  /** When it was written, for keeping only the latest. */
  at: number;
}

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function keys(store: Storage): string[] {
  const found: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const name = store.key(i);
    if (name?.startsWith(PREFIX)) {
      found.push(name);
    }
  }
  return found;
}

/** The draft kept for the dashboard; with `version`, only one made on that version. */
export function readDraft(
  owner: DraftOwner,
  dashboardId: string,
  version?: number,
): KeptDraft | null {
  try {
    const raw = storage()?.getItem(key(owner, dashboardId)) ?? null;
    if (raw === null) {
      return null;
    }
    const kept = JSON.parse(raw) as Partial<Stored> | null;
    if (
      kept === null ||
      typeof kept !== "object" ||
      // Written by this account in this organization, for this version.
      kept.userId !== owner.userId ||
      kept.orgId !== owner.orgId ||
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

/** Keeps `draft` for the dashboard, or forgets it with `null`. */
export function writeDraft(owner: DraftOwner, dashboardId: string, draft: KeptDraft | null): void {
  const store = storage();
  if (store === null) {
    return;
  }
  try {
    if (draft === null) {
      store.removeItem(key(owner, dashboardId));
      return;
    }
    const stored: Stored = { ...draft, userId: owner.userId, orgId: owner.orgId, at: Date.now() };
    try {
      store.setItem(key(owner, dashboardId), JSON.stringify(stored));
    } catch {
      // No room for both: the draft matters more than what it was made on.
      store.setItem(key(owner, dashboardId), JSON.stringify({ ...stored, base: undefined }));
    }
    // Only the latest few: this one and the newest others; older drafts of this tab go.
    const mine = key(owner, dashboardId);
    const ages = keys(store)
      .filter((name) => name !== mine)
      .map((name) => {
        try {
          return { name, at: (JSON.parse(store.getItem(name) ?? "{}") as Partial<Stored>).at ?? 0 };
        } catch {
          return { name, at: 0 };
        }
      });
    ages.sort((a, b) => b.at - a.at);
    for (const old of ages.slice(MAX_KEPT_DRAFTS - 1)) {
      store.removeItem(old.name);
    }
  } catch {
    // Not kept for a reload; the draft still lives on this page.
  }
}

/** Forgets every kept draft of this tab: on signing out or in as someone else. */
export function forgetDrafts(): void {
  const store = storage();
  if (store === null) {
    return;
  }
  try {
    for (const name of keys(store)) {
      store.removeItem(name);
    }
  } catch {
    // Nothing more to do.
  }
}
