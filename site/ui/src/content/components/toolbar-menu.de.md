---
lead: "Ein leiser Button, der ein Menü mit Aktionen öffnet. Nimm ihn, wo eine Werkzeugleiste oder Zeile mehr Aktionen als Platz hat."
example: toolbar-menu
accessibility:
  - term: "Muster"
    text: "Das Muster Menü-Button: Der Button hat `aria-haspopup` und `aria-expanded`, das Menü ist ein `role=\"menu\"` mit demselben Label."
  - term: "Tastatur"
    text: "Eingabe und Leertaste öffnen es beim ersten Eintrag, Pfeil nach unten und nach oben beim ersten oder letzten. Pfeiltasten, Pos1, Ende und Anfangsbuchstaben bewegen. Esc und Tab schließen es."
  - term: "Fokus"
    text: "Geht beim Öffnen auf den ersten Eintrag; nicht verfügbare Einträge behalten ihren Platz in der Reihenfolge. Nach einer Wahl oder mit Esc zurück auf den Button."
  - term: "Etwas ist gesetzt"
    text: "`active` gibt dem Button eine leise Füllung, solange in seinem Menü etwas gesetzt ist; das Label sagt, was (`Panel: Umsatz`)."
  - term: "Nicht verfügbare Einträge"
    text: "Ein Eintrag mit `reason` bleibt im Menü, sagt, warum er nicht verfügbar ist, und tut nichts."
rules:
  - do:
      code: '{ key: "move", label: "Verschieben", disabled: true, reason: "Braucht die Rolle Bearbeiter" }'
      text: "Behalte einen Eintrag, der nicht erlaubt ist, und sage, warum."
    dont:
      code: 'entries.filter((entry) => allowed(entry))'
      text: "Einträge, die wortlos verschwinden, sodass du sie suchst."
  - do:
      code: '<ToolbarMenu label="Erstellen" icon="plus" text="Erstellen" appearance="button" … />'
      text: "Worte auf dem Button, wo die Aktionen der Zweck der Stelle sind."
    dont:
      code: '<ToolbarMenu label="Menü" icon="more" … />'
      text: "Ein Label, das nichts darüber sagt, was darin ist."
related:
  - file: MenuSheet
    note: "ein langes Menü auf dem Telefon"
  - file: Menu
    note: "das Menü und seine Einträge"
  - file: ContextMenu
    note: "dieselben Einträge per Rechtsklick"
  - file: IconButton
    note: "eine Aktion als Icon"
---
