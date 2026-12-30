---
lead: "The menu of one thing, opened where it is asked for: a right click, a long press, or Shift+F10 and the menu key on the focused element."
example: context-menu
accessibility:
  - term: "Opening"
    text: "Right click, long press on touch, or Shift+F10 and the menu key. Kalzit’s own menu opens only where a thing has one; elsewhere the browser’s stays."
  - term: "Focus"
    text: "The first available entry has the focus. Escape and Tab close it and give the focus back."
  - term: "Keyboard"
    text: "Arrow keys move round the list, Home and End go to the ends, first letters jump, as in every kit menu."
  - term: "Closing"
    text: "A click elsewhere, a scroll that moves its thing, resizing or leaving the window close it."
rules:
  - do:
      code: 'const menu = useContextMenu({ title: row.name, entries });'
      text: "The same entries as the row’s ToolbarMenu, so the mouse is never the only way."
    dont:
      code: '<Row onContextMenu={…} />'
      text: "Actions only on a right click, with no button and no key to reach them."
related:
  - file: Menu
    note: "the entries and their items"
  - file: ToolbarMenu
    note: "the same menu from a button"
  - file: List
    note: "rows that carry a context menu"
---
