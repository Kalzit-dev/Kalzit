---
lead: "The name of a column that sorts by it. The kit’s table brings it already; use it alone only in the head of a table the kit does not draw."
since: "0.9.2"
example: sort-button
accessibility:
  - term: "Name"
    text: "The column’s name. The mark beside it is not read."
  - term: "State"
    text: "The head cell around it says how the column is sorted, with `aria-sort`."
  - term: "Long texts"
    text: "With `look=\"fill\"` a long name is cut, its mark stays in sight and the whole name stands in the tooltip."
rules:
  - do:
      code: '<th aria-sort={sort}><SortButton sort={sort} onClick={sortNext}>Duration</SortButton></th>'
      text: "The state stands on the cell too."
    dont:
      code: '<TableHeader><SortButton sort="none">Name</SortButton></TableHeader>'
      text: "Inside the kit’s own table. `TableHeader` with `sort` does it."
related:
  - file: Table
    note: "the kit’s table, whose head sorts by itself"
  - file: LegendKey
    note: "an entry of a chart’s legend"
---
