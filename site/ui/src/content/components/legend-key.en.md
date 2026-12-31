---
lead: "One entry of a legend that stands apart from its chart: a mark, a name and a count."
since: "0.9.2"
example: legend-key
accessibility:
  - term: "Role and name"
    text: "With `onClick` a button, else plain text. Name and count are read, the mark is decoration."
  - term: "State"
    text: "`shown` is announced as pressed. A hidden entry is muted and struck through, so it does not depend on color."
rules:
  - do:
      code: '<LegendKey shown={shown} title="Hide Person" onClick={toggle} … >Person</LegendKey>'
      text: "The tooltip says what a press does."
    dont:
      code: '<LegendKey shown onClick={selectAll} … >Person</LegendKey>'
      text: "`shown` where a press selects. It would be read as pressed for no reason."
related:
  - file: Tag
    note: "a value that filters"
  - file: SortButton
    note: "a legend’s column that sorts"
---
