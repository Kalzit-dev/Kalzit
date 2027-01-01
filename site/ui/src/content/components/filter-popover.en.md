---
lead: "A filter over a list that is more than one choice, such as a time range with days of its own: a button that opens its controls."
since: "0.9.2"
example: filter-popover
accessibility:
  - term: "Name"
    text: "The button is named by `label` and, once something is set, by `value` too."
  - term: "Keyboard"
    text: "The focus moves into the box; Escape closes it and returns to the button."
  - term: "Phone"
    text: "In the sheet of a `ListToolbar` its controls stand there as they are."
rules:
  - do:
      code: '<FilterPopover label="Time range" value="Last 7 days">…</FilterPopover>'
      text: "What is set can be read without opening it."
    dont:
      code: '<FilterPopover label="Role"><Select … /></FilterPopover>'
      text: "One choice out of a list. A `LabelledSelect` needs one press less."
related:
  - file: ListToolbar
    note: "the row it stands in"
  - file: Popover
    note: "a box next to any button"
  - file: FilterChip
    note: "filters that are added one by one"
---
