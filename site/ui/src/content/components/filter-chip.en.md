---
lead: "One filter that applies now, as a chip whose parts can each be changed, with a button that removes it."
since: "0.9.2"
example: filter-chip
accessibility:
  - term: "Name"
    text: "`removeLabel` names the filter: “Remove region = eu”."
  - term: "Keyboard"
    text: "Every part and every remove button is a tab stop."
  - term: "Focus"
    text: "After a removal it goes to the next chip, at last to `afterLast`, usually “Add filter”."
  - term: "State"
    text: "A `resting` filter is muted. Say in its text why it does nothing now."
rules:
  - do:
      code: '<FilterChipPart tone="value" open={open} onClick={edit}>eu</FilterChipPart>'
      text: "Each part opens the popup at its own place."
    dont:
      code: '<FilterChip …><FilterChipPart …>eu</FilterChipPart></FilterChip>'
      text: "Only a value, without the field it filters."
related:
  - file: Tag
    note: "a value that is only taken away or toggled"
  - file: FilterPopover
    note: "a filter over a list"
  - file: ListToolbar
    note: "search and filters of a list"
---

## FilterChips

The list of the chips. Keep it in the page while there are none, so the focus finds its way after the last one.

## FilterChipPart

One part of the filter, a button that opens its popup: the field, the comparison (`sign`) or the value (`value`).
