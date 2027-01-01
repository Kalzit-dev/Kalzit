import { useState } from "react";
import type { Dashboard } from "./api";
import { type DraftOwner, type KeptDraft, readDraft } from "./draftStore";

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
} {
  const [held, setHeld] = useState<Dashboard | null>(null);
  // The dashboard whose kept draft was looked at: once per opening.
  const [looked, setLooked] = useState<string | null>(null);
  if (latest !== undefined && looked !== latest.id) {
    setLooked(latest.id);
    setHeld(keptBase(readDraft(owner, latest.id), latest));
  }
  const shown =
    latest === undefined || held === null || held.id !== latest.id
      ? latest
      : onVersion(held, latest);
  return { shown, hold: setHeld };
}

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
  if (kept === null || kept.version >= latest.version) {
    return null;
  }
  // The view editor's draft is the saved dashboard itself; only its panel is unsaved.
  const base = kept.fromView === true ? kept.model : kept.base;
  if (base === undefined) {
    return null;
  }
  return { ...latest, version: kept.version, title: base.title, model: base };
}
