---
lead: "The box around a list or table that uses the whole width. It measures itself and tells the list in it how much room there is: from 1152 px on the columns share the width, from 1500 px and from 2600 px on further columns join."
example: list-area
accessibility:
  - term: "Structure"
    text: "A plain box without a role. The list or table in it keeps its own name and roles."
  - term: "Columns of a step"
    text: "What a step brings is drawn only where it shows, so a screen reader never hears a value twice or a hidden column."
rules:
  - do:
      code: '<ListArea><List columns label="People">…</List></ListArea>'
      text: "Let the list measure its own width: beside a column of sections it has less room than the page."
    dont:
      code: '@media (min-width: 1500px)'
      text: "Columns that follow the window. They come too early beside another column."
  - do:
      code: 'facts={["Admin", null, "today"]}'
      text: "Name the same facts in every row and `null` for one it does not have, so the columns line up."
    dont:
      code: 'facts={["Admin", "today"]}'
      text: "A fact left out: every later one moves one column to the left."
related:
  - file: List
    note: "rows of one thing"
  - file: Table
    note: "`shared` columns; `TableScroll` measures itself"
---

## ListRoomProvider

Hands on a room that something else measured. `TableScroll` and `ListArea` do it themselves.

## ListStep

Shows its content from a step on (`from`) or until one (`until`): a value under the name that later has a column of its own.
