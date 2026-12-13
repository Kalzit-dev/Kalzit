---
lead: "A quiet button with only an icon, for toolbars and rows. Its label names it and shows as a tooltip."
example: icon-button
accessibility:
  - term: "Role and name"
    text: "A `<button>` named by `label`. The tooltip shows the same words, so it is hidden from screen readers."
  - term: "Tooltip"
    text: "Shows on hover and on keyboard focus, hides with Escape until the pointer or the focus leaves (WCAG 1.4.13). Not while the menu or pane it opened is showing."
  - term: "Keys"
    text: "With `shortcut`, the tooltip shows the keys, and screen readers hear them through `aria-keyshortcuts` or, for a key sequence, in the name."
  - term: "Focus"
    text: "A neutral ring, only on `:focus-visible`."
rules:
  - do:
      code: '<IconButton icon="trash" label="Delete “Orders”" />'
      text: "A label that says what happens, and to what."
    dont:
      code: '<IconButton icon="trash" label="Icon" />'
      text: "A label that names the picture instead of the action."
  - do:
      code: '<Button icon="save" variant="primary">Save</Button>'
      text: "The main action of a view in words, as a `Button`."
    dont:
      code: '<IconButton icon="save" label="Save" />'
      text: "The main action hidden behind an icon."
related:
  - file: Button
    note: "an action in words"
  - file: ToolbarMenu
    note: "several actions behind one icon"
  - file: FloatingTooltip
    note: "the tooltip under it"
---

## WithTooltip

Puts the tooltip of `IconButton` on another control: it shows `label` under the control on hover and on keyboard focus. The control must carry the same words as its own name.
