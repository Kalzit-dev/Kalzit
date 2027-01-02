---
lead: "A small chip for a value that belongs to something: a label, a filter, a step. It can carry a button that removes it, or be a toggle."
example: tag
accessibility:
  - term: "Reading"
    text: "Its text is read where it stands."
  - term: "Remove"
    text: "The remove button is named by `removeLabel`, which says what goes: “Remove filter region = eu”. An icon alone says nothing."
  - term: "Toggle"
    text: "With `onToggle` the whole tag is a button with `aria-pressed`; the chosen one has a quiet fill."
  - term: "Press"
    text: "With `onPress` it is a plain button that does something with its value; `icon` shows what kind of value it is."
  - term: "Look"
    text: "A neutral pill in a hairline, never a colored frame."
rules:
  - do:
      code: '<Tag mono onRemove={remove} removeLabel="Remove filter region = eu">region = eu</Tag>'
      text: "A remove button that names what it removes."
    dont:
      code: '<Tag onRemove={remove} removeLabel="Remove">region = eu</Tag>'
      text: "Several “Remove” buttons in a row that all sound the same."
related:
  - file: Badge
    note: "a count or a state, not a value"
  - file: SegmentedControl
    note: "one of a few values"
---
