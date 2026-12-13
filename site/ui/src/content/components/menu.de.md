---
lead: "Eine Liste von Aktionen oder Möglichkeiten für eine Sache. Sie öffnet sich aus einem ToolbarMenu oder als ContextMenu; die Einträge sind in beiden dieselben."
example: menu
accessibility:
  - term: "Rollen"
    text: "`role=\"menu\"`, benannt durch `label`; Einträge sind `menuitem`, `menuitemradio` oder `menuitemcheckbox` mit `aria-checked`."
  - term: "Tastatur"
    text: "Pfeiltasten bewegen rundum durch die Liste, Pos1 und Ende gehen an die Enden, Anfangsbuchstaben springen. Einträge sind nicht in der Tab-Reihenfolge; Tab verlässt das Menü."
  - term: "Nicht verfügbare Einträge"
    text: "Ein Eintrag mit `reason` bleibt, ist `aria-disabled`, sagt in seinem Titel, warum, und tut nichts."
  - term: "Gefahr"
    text: "`danger` gibt dem Eintrag die Gefahrenfarbe; seine Worte sagen trotzdem, was geschieht."
rules:
  - do:
      code: '{ key: "delete", label: "Löschen", icon: "trash", danger: true, onSelect: … }'
      text: "Der zerstörende Eintrag zuletzt, nach einer Trennlinie."
    dont:
      code: '{ key: "delete", label: "Löschen", … }, { key: "open", label: "Öffnen", … }'
      text: "Löschen zuerst, wo eine schnelle Wahl landet."
  - do:
      code: '{ kind: "radio", key: "compact", label: "Kompakt", checked: true, … }'
      text: "Die Wahl eines Werts als Radio-Einträge in einer Gruppe."
    dont:
      code: '{ key: "compact", label: "✓ Kompakt", … }'
      text: "Ein Haken im Label: Ein Screenreader hört ihn nicht als gewählt."
related:
  - file: ToolbarMenu
    note: "öffnet ein Menü aus einem Button"
  - file: ContextMenu
    note: "öffnet ein Menü dort, wo danach gefragt wird"
  - file: Select
    note: "ein Wert aus einer Liste, keine Aktion"
---

## MenuItemContent

Was ein Eintrag zeigt: den Platz für Icon oder Haken, das Label und eine Beschreibung, und seine Tasten oder eine Notiz. Für einen eigenen Eintrag, der trotzdem wie die anderen aussieht.

## MenuItem

Ein Eintrag: eine Aktion, oder mit `kind` ein Radio- oder Checkbox-Eintrag. Mit `reason` ist er sichtbar, aber nicht verfügbar, und sagt, warum. `name` gibt einen Namen, der nennt, worauf er wirkt.

## MenuSeparator

Eine Linie zwischen Gruppen von Einträgen.

## MenuHeading

Eine leise Überschrift über den folgenden Einträgen; selbst kein Eintrag.

## MenuGroup

Einträge, die unter einem Label zusammengehören, etwa die Radio-Einträge einer Wahl.

## MenuAccount

Wer oder was das Menü betrifft, über seinen Einträgen: ein Name und eine leisere zweite Zeile.

## MenuEntries

Zeichnet eine Liste von Einträgen als Menüeinträge, dieselbe Liste, die `ToolbarMenu` und `ContextMenu` nehmen. `onChosen` läuft vor der Aktion des Eintrags und sagt, ob der Fokus zurückgeht.
