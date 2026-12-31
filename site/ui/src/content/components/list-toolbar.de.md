---
lead: "Die Reihe über einer Liste, die sie durchsucht, filtert und sortiert: zuerst die Suche, dann Auswahlen mit ihrem Label im Rahmen, dann am Ende, was auf die ganze Liste wirkt."
example: list-toolbar
accessibility:
  - term: "Gruppe"
    text: "Mit `label` ist die Reihe eine benannte Gruppe, für eine Liste, deren Überschrift nicht schon sagt, wozu die Bedienelemente gehören."
  - term: "Suche"
    text: "Ein Suchfeld mit seinem Label für Screenreader und, wenn keiner angegeben ist, als Platzhalter."
  - term: "Auswahlen"
    text: "Jede Auswahl ist durch das Wort in ihrem Rahmen benannt, als echtes `label`."
  - term: "Wenig Platz"
    text: "Die Reihe bricht als Ganzes um; auf dem Telefon nimmt die Suche die ganze Breite, und die Filter ziehen hinter einen Button (`FilterSheet`)."
rules:
  - do:
      code: '<ListSearch label="Name oder Art suchen" … />'
      text: "Ein Suchlabel, das sagt, was durchsucht wird."
    dont:
      code: '<ListSearch label="Suchen" … />'
      text: "Eine Suche, die nicht sagt, was sie findet."
  - do:
      code: '<ListToolbarEnd><Button>Alle testen</Button></ListToolbarEnd>'
      text: "Aktionen auf die ganze Liste am Ende der Reihe."
    dont:
      code: '<ListToolbar><Button variant="primary">Hinzufügen</Button>…'
      text: "Die Hauptaktion der Seite in der Reihe: Sie gehört in den Kopf der Seite."
related:
  - file: List
    note: "die Zeilen darunter"
  - file: Select
    note: "die Auswahl in LabelledSelect"
  - file: Page
    note: "die eigenen Aktionen der Seite"
---

## ListSearch

Das Suchfeld einer Liste: eine Lupe im Feld, sein Label nur für Screenreader und ein Button, der es leert, solange etwas getippt ist. Die Seite filtert die Liste, während sich der Wert ändert. `size="small"` ist für eine Suche in einer Leiste über einem Ergebnis, neben kleinen Bedienelementen.

## LabelledSelect

Eine Auswahl mit ihrem Label im selben Rahmen: das Label in der gedämpften Textfarbe, eine Haarlinie, dann das `Select` des Kits ohne eigenen Rahmen.

## ListToolbarEnd

Was auf die ganze Liste wirkt, etwa alle testen oder ein Export, am Ende der Reihe.

## FilterSheet

Die Filter einer Seite hinter einem Button auf dem Telefon. Der Button nennt den einen gesetzten Filter oder ihre Anzahl. Er öffnet ein Blatt von unten mit denselben Bedienelementen, und sie gelten sofort.
