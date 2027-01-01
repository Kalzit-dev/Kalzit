---
lead: "Ein Eintrag einer Legende, die neben ihrem Diagramm steht: ein Zeichen, ein Name und eine Anzahl."
since: "0.9.2"
example: legend-key
accessibility:
  - term: "Rolle und Name"
    text: "Mit `onClick` ein Button, sonst einfacher Text. Name und Anzahl werden vorgelesen, das Zeichen ist Schmuck."
  - term: "Zustand"
    text: "`shown` wird als gedrückt angesagt. Ein ausgeblendeter Eintrag ist blasser und durchgestrichen, hängt also nicht an der Farbe."
rules:
  - do:
      code: '<LegendKey shown={shown} title="Person ausblenden" onClick={toggle} … >Person</LegendKey>'
      text: "Der Tooltip sagt, was ein Druck tut."
    dont:
      code: '<LegendKey shown onClick={selectAll} … >Person</LegendKey>'
      text: "`shown`, wo ein Druck auswählt. Es würde ohne Grund als gedrückt vorgelesen."
related:
  - file: Tag
    note: "ein Wert, der filtert"
  - file: SortButton
    note: "eine Spalte einer Legende, die sortiert"
---
