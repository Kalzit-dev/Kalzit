---
lead: "Several free values in one field, each a tag: names of fields, addresses. A pasted list becomes one tag per line."
since: "0.9.2"
example: tag-input
accessibility:
  - term: "Keyboard"
    text: "Enter adds what is typed. Backspace in the empty field takes the last tag away. Every remove button is a tab stop."
  - term: "Focus"
    text: "After a removal it goes to the next tag, at last to the field."
  - term: "Error"
    text: "A value the place does not take goes back into the field, and the `Field` says why."
  - term: "Loading"
    text: "With `busy` it waits for the running save; what is typed stays."
rules:
  - do:
      code: 'removeLabel: `Remove ${name}`'
      text: "Each button names what it removes."
    dont:
      code: '<Input placeholder="a, b, c" />'
      text: "A list with commas in a plain field."
related:
  - file: MultiSelect
    note: "several values out of a list"
  - file: Tag
    note: "one value outside a field"
  - file: FilterChip
    note: "filters, each changed in a popup"
---
