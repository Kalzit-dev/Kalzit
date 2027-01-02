---
lead: "Ein Block von Start: eine Karte, so hoch wie ihr Platz, mit einer Titelzeile, die nie umbricht, und den Zuständen, die jeder Block kennt."
since: "0.9.2"
example: start-block
accessibility:
  - term: "Name"
    text: "Ein Bereich, benannt durch seinen Titel, der eine Überschrift ist; `titleAs` setzt ihre Ebene."
  - term: "Menü"
    text: "Das Menü zeigt sich unter dem Zeiger, mit dem Fokus im Block und auf Touch immer. Mit Tab ist es jederzeit erreichbar."
  - term: "Laden"
    text: "`aria-busy`, solange er lädt. Neue Werte meldet ein Block nicht von selbst."
rules:
  - do:
      code: 'state={{ kind: "missing", onRemove }}'
      text: "Der Satz des Kits, der nichts über das Ziel verrät."
    dont:
      code: 'state={{ kind: "error", text: "„Gehälter“ darfst du nicht lesen." }}'
      text: "Ein Grund, der den Namen von etwas verrät, das die Person nicht sehen darf."
  - do:
      code: 'state={{ kind: "empty", text: "Noch keine Favoriten. …" }}'
      text: "Ein Satz, der sagt, wie etwas hineinkommt."
    dont:
      code: 'state={{ kind: "empty", text: "Keine Daten" }}'
      text: "Eine Sackgasse."
related:
  - file: FitList
    note: "die Liste in einem Block"
  - file: Card
    note: "ein Abschnitt jeder anderen Seite"
  - file: EmptyState
    note: "eine leere Seite oder Liste"
---
