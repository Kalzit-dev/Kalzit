---
lead: "A search with its list of hits, each of which does something: a setting that opens, a step that is added. The list stands under the field or over the page."
since: "0.9.2"
example: combobox
accessibility:
  - term: "Keyboard"
    text: "One tab stop, the field. The arrow keys move through the list, Enter chooses, Escape does what `onEscape` says."
  - term: "Announced"
    text: "`status` reads out how many entries were found. The active entry is read as you move."
  - term: "State"
    text: "A disabled entry is read with its reason. With `multiple` the chosen ones are announced as selected."
rules:
  - do:
      code: 'status={typed === "" ? "" : "3 settings found"}'
      text: "The count is read out, not only seen."
    dont:
      code: '<Field label="Country"><ComboboxField … /></Field>'
      text: "A value in a form. That is a `Select`, which searches too."
related:
  - file: Select
    note: "one value of a form"
  - file: MultiSelect
    note: "several values of a form"
  - file: DialogSearchHead
    note: "the head of a dialog that is searched"
  - file: Menu
    note: "a few actions without a search"
---

## ComboboxField

The search field. `look="line"` makes it the head of a dialog, such as the command palette.

## ComboboxList

The entries, in groups or plain. `renderOption` draws one; all of its text is its name. `layout="grid"` for short entries in columns, `commands` for a command palette.

## ComboboxPopup

The list over the page, right below the field of its `Combobox`, with what belongs to it, such as “Nothing found.”
