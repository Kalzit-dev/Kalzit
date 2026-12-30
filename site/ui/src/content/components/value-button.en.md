---
lead: "A value or a name that is a button and reads as text: a cell of a table, a field of a document, the name of a node."
since: "0.9.2"
example: value-button
accessibility:
  - term: "Role and name"
    text: "A button, named by the value it shows."
  - term: "State"
    text: "`pressed` for one of several that can be selected (`aria-pressed`), `current` for the one shown now (`aria-current`)."
  - term: "Pointer"
    text: "`target=\"line\"` makes it as high as a pointer target; `target=\"pad\"` adds a transparent rim that moves nothing, for a table’s row."
  - term: "Look"
    text: "A name is underlined on hover. A value that sets something has a dotted line at rest, so it is told from the values beside it."
rules:
  - do:
      code: '<ValueButton look="value" target="pad" onClick={setRegion}>eu-central</ValueButton>'
      text: "A value in a table that sets a variable."
    dont:
      code: '<ValueButton onClick={save}>Save</ValueButton>'
      text: "An action in words. It needs the look of a button."
related:
  - file: Button
    note: "an action in words; its variant `link` inside a sentence"
  - file: Tag
    note: "a value that filters or can be taken away"
  - file: RowButton
    note: "the whole row is the button"
---
