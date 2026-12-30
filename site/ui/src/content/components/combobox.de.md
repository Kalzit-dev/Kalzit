---
lead: "Eine Suche mit ihrer Trefferliste, in der jeder Treffer etwas tut: eine Einstellung öffnen, einen Schritt hinzufügen. Die Liste steht unter dem Feld oder über der Seite."
since: "0.9.2"
example: combobox
accessibility:
  - term: "Tastatur"
    text: "Ein Tabstopp, das Feld. Die Pfeiltasten bewegen durch die Liste, Eingabe wählt, Escape tut, was `onEscape` sagt."
  - term: "Ansage"
    text: "`status` liest vor, wie viele Einträge gefunden wurden. Der aktive Eintrag wird beim Bewegen vorgelesen."
  - term: "Zustand"
    text: "Ein deaktivierter Eintrag wird mit seinem Grund vorgelesen. Mit `multiple` werden die gewählten als ausgewählt angesagt."
rules:
  - do:
      code: 'status={typed === "" ? "" : "3 Einstellungen gefunden"}'
      text: "Die Anzahl wird vorgelesen und ist nicht nur zu sehen."
    dont:
      code: '<Field label="Land"><ComboboxField … /></Field>'
      text: "Ein Wert in einem Formular. Das ist ein `Select`, der auch sucht."
related:
  - file: Select
    note: "ein Wert eines Formulars"
  - file: MultiSelect
    note: "mehrere Werte eines Formulars"
  - file: DialogSearchHead
    note: "der Kopf eines Dialogs, der durchsucht wird"
  - file: Menu
    note: "wenige Aktionen ohne Suche"
---

## ComboboxField

Das Suchfeld. `look="line"` macht es zum Kopf eines Dialogs, etwa der Befehlspalette.

## ComboboxList

Die Einträge, in Gruppen oder ohne. `renderOption` zeichnet einen; sein ganzer Text ist sein Name. `layout="grid"` für kurze Einträge in Spalten, `commands` für eine Befehlspalette.

## ComboboxPopup

Die Liste über der Seite, direkt unter dem Feld ihrer `Combobox`, mit dem, was dazugehört, etwa „Nichts gefunden.“
