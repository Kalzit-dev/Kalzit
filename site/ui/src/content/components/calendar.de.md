---
lead: "Ein Monat mit Tagen, aus dem du einen wählst, für einen einzelnen Tag oder das Ende eines Zeitraums."
since: "0.9.2"
example: calendar
accessibility:
  - term: "Tastatur"
    text: "Drei Tab-Halte: die zwei Monats-Buttons und die Tage als einer. In den Tagen bewegen die Pfeiltasten um einen Tag oder eine Woche, Bild auf und Bild ab um einen Monat, mit Umschalt um ein Jahr, Pos1 und Ende an die Enden der Woche. Eingabe oder Leertaste wählt."
  - term: "Vorlesen"
    text: "Jeder Tag wird mit Wochentag und ganzem Datum vorgelesen; heute und die gewählten Tage werden so genannt."
  - term: "Grenzen"
    text: "Tage vor `min` und nach `max` sind aus, und keine Taste führt über die Grenzen hinaus."
rules:
  - do:
      code: '<Popover …><Calendar … /></Popover>'
      text: "Neben einem Feld, damit sich ein bekanntes Datum weiter tippen lässt."
    dont:
      code: '<input type="date" />'
      text: "Die eigene Auswahl des Browsers, die überall anders aussieht."
related:
  - file: Popover
    note: "die Box, in der er sich meist öffnet"
  - file: RangeSlider
    note: "ein Teil eines Zahlenbereichs"
---
