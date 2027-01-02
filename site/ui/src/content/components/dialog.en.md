---
lead: "A question or a short task in a layer above the page. It has one Close, the X in its title line; the footer holds only real actions."
example: dialog
accessibility:
  - term: "Role and name"
    text: "`role=\"dialog\"` with `aria-modal`, named by its title. With `alert` it is an `alertdialog`, and its text is read at once."
  - term: "Keyboard"
    text: "Tab and Shift+Tab stay inside. Escape closes only the topmost layer."
  - term: "Focus"
    text: "On open, focus goes to `initialFocus`, else to the first element with `data-autofocus`, else to the first control; to the X only when there is nothing else. On close it goes back to where it was, or next to it when that is gone."
  - term: "On a phone"
    text: "A dialog fills the screen. A short question with `fit`, such as every `ConfirmDialog`, is a sheet at the lower edge, as tall as its content."
  - term: "Typed input"
    text: "Escape and the Back button keep what was typed, and say so. Cancel and the X discard it. With `locked`, while a change that cannot be taken back is on its way, Escape, the Back button and the X wait for the answer."
rules:
  - do:
      code: 'footer={<><Button onClick={close}>Cancel</Button><Button variant="primary">Rename</Button></>}'
      text: "One Close: the X in the title line. The footer holds the actions, the main one named by what it does."
    dont:
      code: 'footer={<Button onClick={close}>Close</Button>}'
      text: "A second Close in the footer, next to the X."
  - do:
      code: '<ConfirmDialog title="Delete dashboard?" confirmLabel="Delete" … />'
      text: "Before something final, ask with `ConfirmDialog`. Focus starts on Cancel."
    dont:
      code: '<Dialog title="Are you sure?" footer={<Button variant="primary">OK</Button>} … />'
      text: "A plain dialog with “OK” before something that cannot be undone."
related:
  - file: Drawer
    note: "a panel from the side, for longer work"
  - file: Popover
    note: "a small box next to its button"
  - pattern: dialogs
    note: "pattern"
---

## DialogText

Muted text in a dialog: the question of a confirmation, or a short explanation.

## FormDialog

A dialog that is one form: fields in the body, Cancel and the submit button in the footer, with one primary action named by what it does. Enter in a field submits. Each field shows its own error; `error` holds only what belongs to no field.

## ConfirmDialog

Asks before something that cannot be undone. Focus starts on Cancel, so Enter does not confirm. While busy, the confirmation answers no clicks.
