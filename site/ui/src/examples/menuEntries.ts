import type { MenuEntry } from "../../../../ui/src/components/Menu";
import type { Locale } from "../i18n/routes";

const TEXT = {
  en: {
    open: "Open",
    copy: "Copy link",
    move: "Move",
    reason: "Needs the editor role",
    compact: "Compact",
    comfortable: "Comfortable",
    delete: "Delete",
  },
  de: {
    open: "Öffnen",
    copy: "Link kopieren",
    move: "Verschieben",
    reason: "Braucht die Rolle Bearbeiter",
    compact: "Kompakt",
    comfortable: "Bequem",
    delete: "Löschen",
  },
};

/** The entries of the menu examples: actions, one with a reason, a choice and a danger. */
export function menuEntries(locale: Locale): readonly MenuEntry[] {
  const text = TEXT[locale];
  const none = () => undefined;
  return [
    { key: "open", label: text.open, icon: "star", onSelect: none },
    { key: "copy", label: text.copy, icon: "copy", onSelect: none },
    { key: "move", label: text.move, disabled: true, reason: text.reason, onSelect: none },
    { kind: "separator", key: "s1" },
    { kind: "radio", key: "compact", label: text.compact, checked: true, onSelect: none },
    { kind: "radio", key: "comfortable", label: text.comfortable, checked: false, onSelect: none },
    { kind: "separator", key: "s2" },
    { key: "delete", label: text.delete, icon: "trash", danger: true, onSelect: none },
  ];
}
