---
lead: "A choice of a few values that applies at once, all in view. The chosen part has a quiet fill and weight, never the accent."
example: segmented-control
accessibility:
  - term: "Role and name"
    text: "A `radiogroup` of radio buttons, named with `label` or `labelledBy`."
  - term: "Keyboard"
    text: "Arrow keys move and choose; Tab leaves the group."
  - term: "Narrow room"
    text: "Where the row is wider than its room, the parts stand one under the other at full width. On a phone one select with the chosen part takes their place."
  - term: "Icons only"
    text: "A part without words needs a `name`. Screen readers read it, and it shows as a tooltip on hover and keyboard focus."
  - term: "Unavailable values"
    text: "A value with `disabled` stays in view and cannot be chosen."
rules:
  - do:
      code: 'options={[{ value: "list", label: "List" }, { value: "cards", label: "Cards" }]}'
      text: "A few short words."
    dont:
      code: 'options={zones.map(…)}'
      text: "A long list squeezed into a row: that is a `Select`."
related:
  - file: Select
    note: "a choice from a longer list"
  - file: Tabs
    note: "switches between views of a page"
  - file: Switch
    note: "on or off"
---
