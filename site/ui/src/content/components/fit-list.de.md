---
lead: "Eine Liste, die so viele Zeilen zeigt, wie an ihren Platz passen, ohne Rollbalken, und sagt, wie viele es noch gibt."
since: "0.9.2"
example: fit-list
accessibility:
  - term: "Versteckte Zeilen"
    text: "Zeilen, die nicht passen, sind auch für Tastatur und Screenreader nicht erreichbar. Passt eine Zeile mit dem Fokus nicht mehr, geht er zum Titel des Blocks um sie."
  - term: "Gekürzte Namen"
    text: "Jede Zeile ist einzeilig; ein gekürzter Name hat seinen ganzen Text als Tooltip."
rules:
  - do:
      code: '<FitList total={12} link={toDashboards}>…</FitList>'
      text: "Ein Platz mit eigener Höhe und ein Weg zum Rest."
    dont:
      code: '<div style={{ overflow: "auto" }}><List>…</List></div>'
      text: "Eine Liste, die in einer rollenden Seite selbst rollt."
related:
  - file: List
    note: "eine Liste in ihrer ganzen Länge"
  - file: StartBlock
    note: "der Block um sie, dessen Titelzeile „Alle 5“ aufnimmt"
---
