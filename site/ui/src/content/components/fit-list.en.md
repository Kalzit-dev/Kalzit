---
lead: "A list that shows as many rows as its place holds, without a scrollbar, and says how many more there are."
since: "0.9.2"
example: fit-list
accessibility:
  - term: "Hidden rows"
    text: "Rows that do not fit are out of reach for the keyboard and for screen readers too. The focus of a row that stops fitting goes to the title of the block around it."
  - term: "Cut names"
    text: "Every row is one line; a name that is cut has its whole text as a tooltip."
rules:
  - do:
      code: '<FitList total={12} link={toDashboards}>…</FitList>'
      text: "A place with a height of its own, and a way to the rest."
    dont:
      code: '<div style={{ overflow: "auto" }}><List>…</List></div>'
      text: "A list that scrolls inside a page that scrolls."
related:
  - file: List
    note: "a list as long as it is"
  - file: StartBlock
    note: "the block it stands in, whose title line takes “All 5”"
---
