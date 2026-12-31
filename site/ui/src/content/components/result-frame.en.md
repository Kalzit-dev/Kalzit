---
lead: "A table, chart or graph in running text, in one frame with its views and a note below."
since: "0.9.2"
example: result-frame
accessibility:
  - term: "Name"
    text: "`label` names the figure with its kind and size (“Result: table, 3 rows”). It is not shown, the text around it says it."
  - term: "State"
    text: "Empty, failed and withheld each have words of their own; `message` replaces them. Loading shows a skeleton."
  - term: "Look"
    text: "With `height=\"chart\"` or `\"canvas\"` it keeps its height in every state, so the text below does not jump."
rules:
  - do:
      code: 'note="The first 100 of 1,200 rows."'
      text: "It says what was cut."
    dont:
      code: '<Card title="Table">…</Card>'
      text: "A card with a title in the middle of a text."
related:
  - file: Card
    note: "a section of a page with a title"
  - file: Prose
    note: "the text around it"
  - file: Table
    note: "the table alone"
---
