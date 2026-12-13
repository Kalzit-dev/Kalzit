---
lead: "One line of text that its column may cut with an ellipsis. While it is cut, the whole text is its title; while it fits, it has none."
example: cut-text
accessibility:
  - term: "Whole text"
    text: "The text in the page is always whole, so screen readers and the browser’s search read all of it; only the eyes see it cut."
  - term: "Title"
    text: "Set only while the text is cut, so a pointer can show the rest, and no tooltip repeats a text that is in view."
  - term: "Lines"
    text: "With `lines` and a class that clamps it to a few lines, it is cut after the last."
rules:
  - do:
      code: '<CutText className="truncate" text={panel.title} />'
      text: "Names that may be long in a narrow column."
    dont:
      code: '<span className="truncate" title={panel.title}>{panel.title}</span>'
      text: "A title that is always there, even when the whole text is in view."
related:
  - file: Table
    note: "columns that cut their cells"
  - file: List
    note: "rows with long names"
---
