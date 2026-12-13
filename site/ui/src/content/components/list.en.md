---
lead: "Records as rows that sit flush against each other, divided by a line: a name, a quieter line, a fact and the actions at the end."
example: list
accessibility:
  - term: "Role and name"
    text: "A `ul` of `li` rows. Named by `label` where no heading right before it names it."
  - term: "Keyboard"
    text: "With `useRowKeys`, one row is in the tab order, Arrow Up and Arrow Down move between rows, Home and End jump. The controls inside a row stay reachable with Tab."
  - term: "Whole-row actions"
    text: "A row that is a link or a button as a whole is `interactive` and takes the hover tint; a row whose own buttons do the work is not."
  - term: "Found"
    text: "A row reached through a search or a link gets a quiet tint for a moment, never a frame."
rules:
  - do:
      code: '<Row title="Orders" meta="PostgreSQL" actions={<Button>Edit</Button>} />'
      text: "The name first, quieter facts after, actions at the end."
    dont:
      code: '<Row title={<b style={{ color: "red" }}>Orders</b>} />'
      text: "A row of its own look: the list then reads unevenly."
  - do:
      code: '<Card title="Members"><List flush>…</List></Card>'
      text: "In a card, `flush`: the card draws the frame."
    dont:
      code: '<Card title="Members"><List>…</List></Card>'
      text: "A frame in a frame."
related:
  - file: ListToolbar
    note: "search, filter and sort above it"
  - file: Table
    note: "records with many columns to compare"
  - file: Pagination
    note: "page by page through long lists"
  - file: ContextMenu
    note: "the menu of a row"
---

## Row

One row of a `List`: an icon or picture before the title, the title and a quieter line under it, a fact in a column of its own, and the actions at the end. `density="comfortable"` for settings and account rows with a description.
