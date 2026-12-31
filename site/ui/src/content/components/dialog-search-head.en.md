---
lead: "The head of a dialog that is searched as a whole: the title with Close, and the search below. It stands still while the list scrolls."
since: "0.9.2"
example: dialog-search-head
accessibility:
  - term: "Name"
    text: "`titleId` goes to the dialog’s `aria-labelledby`, so the title names it."
  - term: "Announced"
    text: "`count` is for the eye only. Announce the number of hits in a status of your own."
  - term: "Keyboard"
    text: "Handle the arrow keys in the field’s `onKeyDown` to move through the hits."
rules:
  - do:
      code: '<DialogSearchField label="Find a visualization" … />'
      text: "The dialog is there to find one thing."
    dont:
      code: '<DialogSearchHead title="Rename">…</DialogSearchHead>'
      text: "A dialog without a search. That is a `Dialog`."
related:
  - file: Dialog
    note: "a dialog without a search"
  - file: Combobox
    note: "a search with its list of hits"
---

## DialogSearchField

The field in the head: a magnifier, the input and a quiet count at its end.
