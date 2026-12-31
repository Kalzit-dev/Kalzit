---
lead: "A row of controls that always stays one line. Where it gets narrow, its items get shorter or move into a “More” menu, step by step."
since: "0.9.2"
example: toolbar
accessibility:
  - term: "Structure"
    text: "A named group. Every control keeps its own tab stop and its own keys."
  - term: "Focus"
    text: "When the focused control folds, the focus goes to “More”, and back out when it returns."
rules:
  - do:
      code: '<ToolbarItem fold={2} menuEntry={history}>…</ToolbarItem>'
      text: "The least important goes first, under the same name in the menu."
    dont:
      code: '.my-toolbar { overflow-x: auto; }'
      text: "A row that scrolls sideways and hides its end."
related:
  - file: ListToolbar
    note: "search and filters over a list"
  - file: ToolbarMenu
    note: "one button with a menu"
  - file: PageHeader
    note: "the actions of a page"
---

## ToolbarGroup

Controls that stand together, at the start or the end of the row.

## ToolbarItem

One control and when it folds: `shortFrom` for the shorter word, `fold` with a `menuEntry` for the move into “More”, `shrink` for one that may be cut.

## ToolbarDivider

A thin line between two kinds of controls.
