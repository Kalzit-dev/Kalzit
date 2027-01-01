import { useEffect, useState } from "react";
import { isRecord } from "../../api/client";
import { useI18n } from "../../i18n/i18n";
import { showErrorToast } from "../../lib/toasts";
import type { Dashboard } from "./api";
import { type DraftOwner, type KeptDraft, readDraft } from "./draftStore";
import { type DashboardModel, parseModel } from "./model";

/**
 * While someone changes a dashboard, the page keeps the version the change was made on, also when
 * a newer one is read meanwhile (someone else saved, the connection came back): the change stays
 * and its save answers `version_conflict`, which asks how to go on. The page moves to the newest
 * version once the change is saved or discarded. A draft kept from before a reload holds its
 * version the same way.
 */
export function useHeldDashboard(
  latest: Dashboard | undefined,
  owner: DraftOwner,
): {
  /** The version to show: the held one, else the newest. */
  shown: Dashboard | undefined;
  /** Keeps `base` on the page, or lets it go with `null`. */
  hold: (base: Dashboard | null) => void;
  /** The view's key: a version of its own starts from a clean state. */
  viewKey: string;
  /**
   * The view `key` goes on, as it is, on the version its own late save stored: nothing open in
   * it closes, and what was changed since counts against that version.
   */
  goOnWith: (saved: Dashboard, key: string) => void;
} {
  const { t } = useI18n();
  const [held, setHeld] = useState<Dashboard | null>(null);
  const [kept, setKept] = useState<{ version: string; key: string } | null>(null);
  // The dashboard whose kept draft was looked at: once per opening, and again when it comes back
  // after it was gone or closed to the person.
  const [looked, setLooked] = useState<string | null>(null);
  const [missed, setMissed] = useState(false);
  if (latest !== undefined && looked !== latest.id) {
    const draft = readDraft(owner, latest.id);
    setLooked(latest.id);
    setHeld(keptBase(draft, latest));
    setMissed(isLost(draft, latest));
  } else if (latest === undefined && looked !== null) {
    setLooked(null);
    setHeld(null);
  }
  // Said once: the view of the newer version forgets that draft.
  useEffect(() => {
    if (missed) {
      showErrorToast(t("dashboards.draftLost"));
      setMissed(false);
    }
  }, [missed, t]);
  const shown =
    latest === undefined || held === null || held.id !== latest.id
      ? latest
      : onVersion(held, latest);
  const version = shown === undefined ? "" : versionKey(shown);
  return {
    shown,
    hold: setHeld,
    viewKey: kept?.version === version ? kept.key : version,
    goOnWith: (saved, key) => {
      setHeld((current) => (current === null ? null : saved));
      setKept({ version: versionKey(saved), key });
    },
  };
}

const versionKey = (dashboard: Dashboard) => `${dashboard.id}:${dashboard.version}`;

/**
 * The held version with what is not part of it as the newest answer says: rights, folder, trash,
 * the contents of linked panels and analyses.
 */
export function onVersion(held: Dashboard, latest: Dashboard): Dashboard {
  if (held.version === latest.version) {
    return latest;
  }
  return {
    ...latest,
    version: held.version,
    title: held.title,
    model: held.model,
    libraryPanels: { ...held.libraryPanels, ...latest.libraryPanels },
    analyses: { ...held.analyses, ...latest.analyses },
  };
}

/** The version a kept draft was made on when a newer one was saved since; `null` without work. */
export function keptBase(kept: KeptDraft | null, latest: Dashboard): Dashboard | null {
  if (kept === null || kept.version >= latest.version || isSaved(kept, latest.model)) {
    return null;
  }
  // The view editor's draft is the saved dashboard itself; only its panel is unsaved.
  // So is a draft without a change; it matters for what the open editor holds.
  const base =
    kept.fromView === true || (kept.unchanged === true && editorChanged(kept))
      ? kept.model
      : kept.base;
  if (base === undefined) {
    return null;
  }
  return { ...latest, version: kept.version, title: base.title, model: base };
}

/** Whether a kept draft cannot come back: on an older version, and without what it was made on. */
export function isLost(kept: KeptDraft | null, latest: Dashboard): boolean {
  return (
    kept !== null &&
    kept.version < latest.version &&
    kept.unchanged !== true &&
    !isSaved(kept, latest.model) &&
    keptBase(kept, latest) === null
  );
}

/** Whether `saved` holds all of the kept work: its save arrived while the page was loaded again. */
function isSaved(kept: KeptDraft, saved: DashboardModel): boolean {
  const { editor } = kept;
  if (editor !== undefined && !same(editor.panel, panelOf(saved, editor.key))) {
    return false;
  }
  return kept.fromView === true || same(parseModel(kept.model, kept.model.title), saved);
}

const editorChanged = ({ editor, model }: KeptDraft) =>
  editor !== undefined && !same(editor.panel, panelOf(model, editor.key));

const panelOf = (model: DashboardModel, id: string) => model.panels.find((p) => p.id === id);

/** The same content, whatever order the fields stand in. */
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}

function sorted(_key: string, value: unknown): unknown {
  return isRecord(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value;
}
