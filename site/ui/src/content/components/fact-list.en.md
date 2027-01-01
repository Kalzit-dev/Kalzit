---
lead: "Facts as terms and values: what an answer read, where data goes, what a thing is made of."
since: "0.9.2"
example: fact-list
accessibility:
  - term: "Structure"
    text: "A real `dl`, so a screen reader reads each value with its term."
  - term: "Phone"
    text: "The values move under their terms."
rules:
  - do:
      code: '{ term: "Data source", value: "Orders" }'
      text: "A short term, each once in the list."
    dont:
      code: '<p>Data source: Orders, Rows: 1,200</p>'
      text: "Pairs run together in a sentence."
related:
  - file: Table
    note: "several things with the same columns"
  - file: FigureTile
    note: "a number that stands out"
  - file: FileValuesCard
    note: "values from the file or the environment"
---
