---
lead: "Eine Tabelle, ein Diagramm oder ein Graph im Fließtext, in einem Rahmen mit seinen Ansichten und einer Notiz darunter."
since: "0.9.2"
example: result-frame
accessibility:
  - term: "Name"
    text: "`label` benennt die Abbildung mit Art und Größe („Ergebnis: Tabelle, 3 Zeilen“). Es ist nicht zu sehen, der Text darum sagt es."
  - term: "Zustand"
    text: "Leer, fehlgeschlagen und zurückgehalten haben je eigene Worte; `message` ersetzt sie. Beim Laden steht ein Skeleton da."
  - term: "Aussehen"
    text: "Mit `height=\"chart\"` oder `\"canvas\"` behält er in jedem Zustand seine Höhe, damit der Text darunter nicht springt."
rules:
  - do:
      code: 'note="Die ersten 100 von 1.200 Zeilen."'
      text: "Sie sagt, was fehlt."
    dont:
      code: '<Card title="Tabelle">…</Card>'
      text: "Eine Karte mit Titel mitten in einem Text."
related:
  - file: Card
    note: "ein Abschnitt einer Seite mit Titel"
  - file: Prose
    note: "der Text darum"
  - file: Table
    note: "die Tabelle allein"
---
