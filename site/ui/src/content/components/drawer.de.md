---
lead: "Eine modale Fläche, die vom Endrand über die abgedunkelte Seite kommt, für Details neben der Seite, die keinen ganzen Dialog brauchen."
example: drawer
accessibility:
  - term: "Rolle und Name"
    text: "Ein modaler `dialog`, benannt durch seinen Titel. Er hat einen Button zum Schließen, das X in der Titelzeile."
  - term: "Fokus"
    text: "Geht beim Öffnen auf das erste Bedienelement im Inhalt, bleibt beim Bewegen mit Tab darin und kehrt beim Schließen dorthin zurück, wo er war."
  - term: "Schließen"
    text: "Esc (wenn er die oberste Ebene ist), ein Klick auf die abgedunkelte Seite und der Zurück-Button des Browsers schließen ihn; Zurück lässt die Seite dahinter dann, wo sie ist."
  - term: "Auf dem Telefon"
    text: "`edge=\"bottom\"` lässt ihn von unten kommen, als Blatt über die ganze Breite: für ein Ergebnis, das unter das Formular gehört, aus dem es kommt."
  - term: "Scrollen"
    text: "Der Inhalt scrollt für sich; die Titelzeile bleibt, und mit ihr, was in `headerBelow` steht (Tabs)."
rules:
  - do:
      code: '<Drawer title="Anfrage 7f3a" …><dl>…</dl></Drawer>'
      text: "Details einer Sache, während die Liste dahinter sichtbar bleibt."
    dont:
      code: '<Drawer title="Dashboard löschen?" …>'
      text: "Eine Frage, die eine Antwort braucht: Das ist ein `ConfirmDialog`."
related:
  - file: Dialog
    note: "eine Aufgabe oder Frage in der Mitte"
  - file: Popover
    note: "ein kleiner Kasten neben seinem Button"
---
