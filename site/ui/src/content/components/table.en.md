---
lead: "A list as a table: rows of the same kind of thing, columns of their facts. On a phone each row becomes a small card, unless you turn that off."
example: table
accessibility:
  - term: "Structure"
    text: "A real `<table>` with header cells (`scope=\"col\"`). A column without visible text, such as the actions, gets a visually hidden name."
  - term: "Sorting"
    text: "A sortable header is a button. The column says how it is sorted with `aria-sort`, and an arrow shows it."
  - term: "Stacked rows"
    text: "`stack` is on by default. The table roles are spelled out, so a screen reader still hears rows, columns and headers when a phone shows the rows as cards."
  - term: "Data grids"
    text: "Query results keep their columns on a phone: `grid` never stacks. Put it in a `TableScroll`, which scrolls sideways and can be reached with the keyboard while it does."
  - term: "Row actions"
    text: "Name each action with its row (“Edit: Orders”), so a list of the page’s buttons still says what each one does."
rules:
  - do:
      code: '<TableCell label="Status">Connected</TableCell>'
      text: "Give every cell after the first its column’s name, so a stacked row still reads well."
    dont:
      code: '<TableCell>Connected</TableCell>'
      text: "Cells without their column’s name in a table that stacks: a phone shows bare values."
  - do:
      code: '<Table><TableHead>…</TableHead><TableBody>…</TableBody></Table>'
      text: "The kit’s parts: they bring the look, the roles and the stacking."
    dont:
      code: '<table className="table">'
      text: "A raw element with the kit’s classes. The check `kit.test.ts` rejects it."
related:
  - file: List
    note: "rows of one thing without columns"
  - file: ListToolbar
    note: "search and filters above a list or table"
  - file: Pagination
    note: "pages of a long list"
---

## TableHead

The header row group.

## TableBody

The body row group.

## TableRow

One row.

## TableHeader

A column header. Without visible text it needs a visually hidden name. With `sort` it becomes a button that sorts by its column.

## TableCell

One cell. In a table that stacks, `label` names its column on a phone.

## TableScroll

The box around a table that is wider than its place. It scrolls sideways, is named after the table and joins the tab order only while there is something to scroll.
