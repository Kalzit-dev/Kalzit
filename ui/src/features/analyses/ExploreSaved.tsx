import { useEffect, useEffectEvent } from "react";
import type { MenuEntry } from "../../components/Menu";
import type { Language, Translate } from "../../i18n/i18n";
import { relativeTime } from "../../shell/startData";
import { matchesShortcut } from "../../shortcuts/registry";
import type { Analysis } from "./api";

/** "Saved 6 min ago by you". */
export function savedAgoText(
  t: Translate,
  language: Language,
  analysis: Analysis,
  meId: string,
): string {
  const relative = new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" });
  const when = relativeTime(relative, analysis.updatedAt, Date.now(), t("analyses.justNow"));
  return analysis.updatedBy === meId
    ? t("analyses.explore.savedByYou", { when })
    : t("analyses.explore.saved", { when });
}

export interface SaveActions {
  save: () => void;
  saveAs: () => void;
  rename: () => void;
  move: () => void;
  versions: () => void;
  discard: () => void;
}

/** What saving works on now, and what it can do. */
export interface SaveState {
  dirty: boolean;
  mayWrite: boolean;
  busy: boolean;
  /** Why the analysis cannot be saved as another one. */
  copyBlocked?: string | undefined;
  actions: SaveActions;
}

/** The menu beside Save, once the analysis is saved. */
export function saveEntries(
  t: Translate,
  { dirty, mayWrite, busy, copyBlocked, actions }: SaveState,
): readonly MenuEntry[] {
  return [
    {
      key: "save",
      label: t("analyses.explore.save"),
      icon: "save",
      shortcut: "explore.save",
      disabled: !mayWrite || busy,
      onSelect: actions.save,
    },
    {
      key: "saveAs",
      label: t("analyses.menu.saveAs"),
      icon: "copy",
      shortcut: "explore.saveAs",
      reason: copyBlocked,
      description: copyBlocked,
      onSelect: actions.saveAs,
    },
    {
      key: "rename",
      label: t("analyses.menu.rename"),
      icon: "edit",
      disabled: !mayWrite,
      onSelect: actions.rename,
    },
    {
      key: "move",
      label: t("analyses.menu.move"),
      icon: "folder",
      disabled: !mayWrite,
      onSelect: actions.move,
    },
    {
      key: "versions",
      label: t("analyses.menu.versions"),
      icon: "history",
      onSelect: actions.versions,
    },
    { kind: "separator", key: "sep" },
    {
      key: "discard",
      label: t("analyses.menu.discard"),
      icon: "refresh",
      disabled: !dirty,
      onSelect: actions.discard,
    },
  ];
}

/**
 * Explore's keys for saved analyses: Ctrl+S saves, Ctrl+Shift+S saves as, Ctrl+O opens (Cmd on
 * macOS; shortcuts/builtins.ts). Not while a dialog is open, which owns the keyboard then.
 */
export function SaveShortcuts({
  onSave,
  onSaveAs,
  onOpen,
}: {
  onSave: () => void;
  onSaveAs: () => void;
  onOpen: (() => void) | undefined;
}) {
  const save = useEffectEvent(onSave);
  const saveAs = useEffectEvent(onSaveAs);
  const open = useEffectEvent(() => onOpen?.());
  const canOpen = useEffectEvent(() => onOpen !== undefined);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) {
        return;
      }
      // A dialog owns the keyboard; a completion list in the editor does not stop saving.
      if (document.querySelector('[aria-modal="true"]') !== null) {
        return;
      }
      if (matchesShortcut("explore.save", event) || matchesShortcut("explore.saveAs", event)) {
        event.preventDefault();
        // A held key saves once.
        if (event.repeat) {
          return;
        }
        if (event.shiftKey) {
          saveAs();
        } else {
          save();
        }
      } else if (matchesShortcut("explore.open", event) && canOpen()) {
        // Without the right to read analyses, Ctrl+O stays the browser's.
        event.preventDefault();
        open();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  return null;
}
