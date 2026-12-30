---
lead: "The bar that saves an editor. It appears at the lower edge as soon as something is changed, says what is changed, and offers Discard and Save."
example: save-bar
accessibility:
  - term: "Role and name"
    text: "A named region (“Save”, or your `label`), so a screen reader can jump to it."
  - term: "What changed"
    text: "The text names the changed fields. A color alone never says it."
  - term: "While saving"
    text: "The save button shows that it works and keeps the focus. A second click does nothing, and Discard waits."
  - term: "On a phone"
    text: "The bar takes the whole width at the lower edge. Its buttons are as tall as a finger needs."
rules:
  - do:
      code: 'changes={["Time range", "Recipients"]}'
      text: "The names of the changed fields, in the order of the form."
    dont:
      code: 'changes={["2 changes"]}'
      text: "A number the person has to go looking for."
  - do:
      code: '<SaveBar changes={changed} onSave={save} onDiscard={reset} />'
      text: "One bar for a page with several fields that belong together."
    dont:
      code: '<Switch label="Show tips" … /><SaveBar … />'
      text: "A bar for a single switch: that applies at once, with Undo."
related:
  - file: Dialog
    note: "a short form in a layer of its own"
  - file: Toaster
    note: "says that something applied, with Undo"
  - pattern: forms
    note: "pattern"
---

## ActionBar

The same bar with a page’s main actions on a phone, in place of the actions in its header. It has no text; the actions share the width.
