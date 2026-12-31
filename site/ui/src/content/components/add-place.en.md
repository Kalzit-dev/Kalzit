---
lead: "The place where the next one of a list would stand, dashed, with a plus. A press adds it there."
since: "0.9.2"
example: add-place
accessibility:
  - term: "Role and name"
    text: "A button, named by what it adds: “Pin a dashboard”, not only “Add”."
  - term: "Keyboard"
    text: "A tab stop after the last entry, so it is reached in the order of the list."
rules:
  - do:
      code: '<AddPlace onClick={pin}>Pin a dashboard</AddPlace>'
      text: "At the end of the list it adds to."
    dont:
      code: '<Toolbar><AddPlace>New</AddPlace></Toolbar>'
      text: "In a toolbar, where nothing would stand in its place."
related:
  - file: Button
    note: "adding from a title row or a toolbar"
  - file: EmptyState
    note: "the list has nothing yet"
---
