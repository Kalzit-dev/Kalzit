---
lead: "A small box of facts or controls next to the button that opened it. It is not modal: the page around it stays usable."
example: popover
accessibility:
  - term: "Role and name"
    text: "A non-modal `dialog` named by its heading. The button that opens it carries `aria-expanded` and `aria-controls`."
  - term: "Focus"
    text: "Goes to its heading on open. Escape closes it and returns the focus to the button, or with `returnsToOpener` to the other control that opened it."
  - term: "Closing"
    text: "A click outside, and focus that moves on, close it too; the focus then stays where it went. When a choice inside closes it, the focus goes back to the button."
  - term: "Place"
    text: "It opens below its button, above it where the window has no room below, and stays inside the window, so a scrolling panel cannot clip it."
rules:
  - do:
      code: '<Popover title="Refresh every" …><Checkbox … /></Popover>'
      text: "A few controls that belong to one button."
    dont:
      code: '<Popover title="Edit data source" …><Field …/> × 8</Popover>'
      text: "A whole form: that is a `Dialog` or a page."
related:
  - file: Toggletip
    note: "text only, no controls"
  - file: ToolbarMenu
    note: "a list of actions"
  - file: Dialog
    note: "a task that needs the whole attention"
---
