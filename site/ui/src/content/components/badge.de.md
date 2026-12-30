---
lead: "Ein kurzes Wort oder eine Zahl in einer Pille: eine Tatsache zu einer Zeile, eine Anzahl, ein Zustand. Es ist Text und wird vorgelesen, wo es steht."
example: badge
variantNotes:
  - name: BadgeButton
    since: "0.9.2"
    text: "Ein Badge, das ein Button ist, siehe unten."
accessibility:
  - term: "Vorlesen"
    text: "Seine Worte werden vorgelesen, wo sie stehen; es ist kein Button und keine Live-Region."
  - term: "Töne"
    text: "`danger` und `warning` nur für einen Zustand, der ein Problem ist, als getönte Fläche mit seinem Wort. Das Wort trägt die Bedeutung; die Tönung ist nie das einzige Zeichen."
  - term: "Icons"
    text: "Nur Icons mit einer eigenen Zeichnung für die kleine Größe."
rules:
  - do:
      code: '<Badge tone="danger">Feuert</Badge>'
      text: "Ein Problem, in einem Wort benannt."
    dont:
      code: '<Badge tone="danger" />'
      text: "Ein roter Punkt ohne Wort."
  - do:
      code: '<Badge tone="quiet">12</Badge>'
      text: "Eine Anzahl, um die es in der Zeile nicht geht: quiet."
    dont:
      code: '<Badge tone="warning">12</Badge>'
      text: "Eine Warntönung für eine einfache Anzahl."
related:
  - file: Tag
    note: "ein Wert, oft entfernbar"
  - file: Notice
    note: "eine Meldung auf der Seite"
---

## BadgeList

Badges nebeneinander, die umbrechen, als benannte Liste, etwa die Rollen eines Teams.

## BadgeItem

Ein Eintrag einer `BadgeList`, in den Tönen eines `Badge`.

## BadgeButton

Ein Badge, das öffnet, wofür es steht: die Alarme hinter „Feuert“, die Zeilen hinter „×12“. `target` sagt, wo es steht (`pad` in einer Tabellenzeile, `text` neben Text, `control` neben Bedienelementen); `bare` nimmt die Pille weg, für eine ruhige Notiz in einer Kopfzeile. Ein Wert, der filtert, ist ein `Tag`.
