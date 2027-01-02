---
lead: "One block of the Start page: a card as high as its place, with a title line that never wraps and the states every block shares."
since: "0.9.2"
example: start-block
accessibility:
  - term: "Name"
    text: "A section named by its title, which is a heading; `titleAs` sets its level."
  - term: "Menu"
    text: "The menu shows under the pointer, with the focus in the block and always on touch. Tab reaches it at any time."
  - term: "Loading"
    text: "`aria-busy` while it loads. A block reports nothing by itself when new values arrive."
rules:
  - do:
      code: 'state={{ kind: "missing", onRemove }}'
      text: "The kit's own sentence, which says nothing about what is gone."
    dont:
      code: 'state={{ kind: "error", text: "You cannot read “Salaries”." }}'
      text: "A reason that gives away the name of something the person may not see."
  - do:
      code: 'state={{ kind: "empty", text: "No favorites yet. …" }}'
      text: "One sentence that says how something gets here."
    dont:
      code: 'state={{ kind: "empty", text: "No data" }}'
      text: "A dead end."
related:
  - file: FitList
    note: "the list in a block"
  - file: Card
    note: "a section of any other page"
  - file: EmptyState
    note: "an empty page or list"
---
