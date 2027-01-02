---
lead: "A modal panel that comes in from the end edge over a dimmed page, for details next to the page that do not need a whole dialog."
example: drawer
accessibility:
  - term: "Role and name"
    text: "A modal `dialog` named by its title. It has one close button, the X in the title line."
  - term: "Focus"
    text: "Goes to the first control in the body on open, stays inside while Tab moves, and returns to where it was on close."
  - term: "Closing"
    text: "Escape (when it is the topmost layer), a click on the dimmed page and the browser’s Back button close it; Back then leaves the page behind where it is."
  - term: "On a phone"
    text: "`edge=\"bottom\"` brings it in from below, as a sheet across the width: for a result that belongs under the form it came from."
  - term: "Scrolling"
    text: "The body scrolls on its own; the title line stays, and with it what is in `headerBelow` (tabs)."
rules:
  - do:
      code: '<Drawer title="Request 7f3a" …><dl>…</dl></Drawer>'
      text: "Details of one thing, while the list stays in view behind."
    dont:
      code: '<Drawer title="Delete dashboard?" …>'
      text: "A question that needs an answer: that is a `ConfirmDialog`."
related:
  - file: Dialog
    note: "a task or a question in the middle"
  - file: Popover
    note: "a small box next to its button"
---
