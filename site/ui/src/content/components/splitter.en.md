---
lead: "A focusable separator between two panes that sets the size of one of them, as between the preview and the options of the panel editor."
example: splitter
accessibility:
  - term: "Role and name"
    text: "A `separator` with `aria-orientation`, named by `label`, pointing at the pane it sizes with `aria-controls`, and its size as value with its bounds."
  - term: "Keyboard"
    text: "It is in the tab order. Arrow keys move it a step, with Shift a bigger step; Home and End jump to the bounds."
  - term: "Pointer"
    text: "Dragging moves it; while dragging only `onPreview` runs, so the layout follows the pointer without a render per move, and `onChange` keeps the size on release."
rules:
  - do:
      code: '<Splitter label="Resize the options pane" controls="options" … />'
      text: "A name that says which pane it sizes."
    dont:
      code: '<Splitter label="Splitter" … />'
      text: "A name that only says what it is."
related:
  - file: Drawer
    note: "a pane that comes in over the page"
  - file: Page
    note: "the page the panes stand on"
---
