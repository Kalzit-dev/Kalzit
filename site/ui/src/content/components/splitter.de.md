---
lead: "Ein fokussierbarer Trenner zwischen zwei Bereichen, der die Größe eines von ihnen setzt, wie zwischen Vorschau und Optionen im Panel-Editor."
example: splitter
accessibility:
  - term: "Rolle und Name"
    text: "Ein `separator` mit `aria-orientation`, benannt durch `label`, der mit `aria-controls` auf den Bereich zeigt, dessen Größe er setzt, mit der Größe als Wert und ihren Grenzen."
  - term: "Tastatur"
    text: "Er ist in der Tab-Reihenfolge. Pfeiltasten bewegen ihn um einen Schritt, mit Umschalt um einen größeren; Pos1 und Ende springen an die Grenzen."
  - term: "Zeiger"
    text: "Ziehen bewegt ihn; während des Ziehens läuft nur `onPreview`, damit das Layout dem Zeiger ohne neues Zeichnen je Bewegung folgt, und `onChange` behält die Größe beim Loslassen."
rules:
  - do:
      code: '<Splitter label="Größe des Optionsbereichs ändern" controls="options" … />'
      text: "Ein Name, der sagt, welchen Bereich er verändert."
    dont:
      code: '<Splitter label="Trenner" … />'
      text: "Ein Name, der nur sagt, was er ist."
related:
  - file: Drawer
    note: "eine Fläche, die über die Seite kommt"
  - file: Page
    note: "die Seite, auf der die Bereiche stehen"
---
