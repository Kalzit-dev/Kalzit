---
lead: "A row of a list that is a button as a whole: a query that loads, a step of a plan that shows its details."
since: "0.9.2"
example: row-button
accessibility:
  - term: "Role and name"
    text: "A button. All its text is its name, with the fact at its end (`detail`), so keep it short."
  - term: "State"
    text: "`pressed` marks the chosen row with a quiet fill and `aria-pressed`; in forced colors a frame shows it."
  - term: "Keyboard"
    text: "Each row is a tab stop; Enter and Space press it."
rules:
  - do:
      code: '<RowButton pressed={chosen} onClick={load}>Requests per minute</RowButton>'
      text: "The whole row does one thing here on the page."
    dont:
      code: '<RowButton onClick={open}>… <IconButton icon="trash" /></RowButton>'
      text: "A second control inside the button. Use a `Row` with `actions`."
related:
  - file: List
    note: "rows that lead to a page or have actions of their own"
  - file: Menu
    note: "entries of a menu"
  - file: ValueButton
    note: "only the name or a value is the button"
---
