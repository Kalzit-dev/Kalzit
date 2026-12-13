---
lead: "Ein leiser Button nur mit Icon, für Werkzeugleisten und Zeilen. Sein Label benennt ihn und erscheint als Tooltip."
example: icon-button
accessibility:
  - term: "Rolle und Name"
    text: "Ein `<button>`, benannt durch `label`. Der Tooltip zeigt dieselben Worte und ist deshalb für Screenreader verborgen."
  - term: "Tooltip"
    text: "Erscheint beim Darüberfahren und beim Fokus mit der Tastatur, verschwindet mit Esc, bis Zeiger oder Fokus das Element verlassen (WCAG 1.4.13). Nicht, solange das Menü oder die Fläche offen ist, die es geöffnet hat."
  - term: "Tasten"
    text: "Mit `shortcut` zeigt der Tooltip die Tasten, und Screenreader hören sie über `aria-keyshortcuts` oder, bei einer Tastenfolge, im Namen."
  - term: "Fokus"
    text: "Ein neutraler Ring, nur bei `:focus-visible`."
rules:
  - do:
      code: '<IconButton icon="trash" label="„Bestellungen“ löschen" />'
      text: "Ein Label, das sagt, was geschieht, und womit."
    dont:
      code: '<IconButton icon="trash" label="Icon" />'
      text: "Ein Label, das das Bild nennt statt der Aktion."
  - do:
      code: '<Button icon="save" variant="primary">Speichern</Button>'
      text: "Die Hauptaktion einer Ansicht in Worten, als `Button`."
    dont:
      code: '<IconButton icon="save" label="Speichern" />'
      text: "Die Hauptaktion hinter einem Icon versteckt."
related:
  - file: Button
    note: "eine Aktion in Worten"
  - file: ToolbarMenu
    note: "mehrere Aktionen hinter einem Icon"
  - file: FloatingTooltip
    note: "der Tooltip darunter"
---

## WithTooltip

Gibt einem anderen Bedienelement den Tooltip von `IconButton`: Er zeigt `label` unter dem Element, beim Darüberfahren und beim Fokus mit der Tastatur. Das Element muss dieselben Worte als eigenen Namen tragen.
