---
lead: "Ein kleiner Kasten mit Fakten oder Bedienelementen neben dem Button, der ihn geöffnet hat. Er ist nicht modal: Die Seite um ihn bleibt bedienbar."
example: popover
accessibility:
  - term: "Rolle und Name"
    text: "Ein nicht modaler `dialog`, benannt durch seine Überschrift. Der Button, der ihn öffnet, trägt `aria-expanded` und `aria-controls`."
  - term: "Fokus"
    text: "Geht beim Öffnen auf seine Überschrift. Esc schließt ihn und gibt den Fokus an den Button zurück, mit `returnsToOpener` an das andere Element, das ihn geöffnet hat."
  - term: "Schließen"
    text: "Ein Klick daneben und ein Fokus, der weitergeht, schließen ihn auch; der Fokus bleibt dann, wo er ist. Schließt ihn eine Wahl im Inhalt, geht der Fokus an den Button zurück."
  - term: "Platz"
    text: "Er öffnet sich unter seinem Button, darüber, wo das Fenster unten keinen Platz hat, und bleibt im Fenster, damit eine scrollende Fläche ihn nicht abschneidet."
rules:
  - do:
      code: '<Popover title="Aktualisieren alle" …><Checkbox … /></Popover>'
      text: "Wenige Bedienelemente, die zu einem Button gehören."
    dont:
      code: '<Popover title="Datenquelle bearbeiten" …><Field …/> × 8</Popover>'
      text: "Ein ganzes Formular: Das ist ein `Dialog` oder eine Seite."
related:
  - file: Toggletip
    note: "nur Text, keine Bedienelemente"
  - file: ToolbarMenu
    note: "eine Liste von Aktionen"
  - file: Dialog
    note: "eine Aufgabe, die die ganze Aufmerksamkeit braucht"
---
