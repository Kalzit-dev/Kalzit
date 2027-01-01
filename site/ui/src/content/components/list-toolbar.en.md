---
lead: "The row above a list that searches, filters and sorts it: the search first, then selects with their label in the frame, then what acts on the whole list at the end."
example: list-toolbar
accessibility:
  - term: "Group"
    text: "With `label` the row is a named group, for a list whose heading does not already say what the controls belong to."
  - term: "Search"
    text: "A search field with its label for screen readers and, unless one is given, as its placeholder."
  - term: "Selects"
    text: "Each select is labelled by the word in its frame, as a real `label`."
  - term: "Narrow room"
    text: "The row wraps as a whole; on a phone the search takes the whole width, and the filters move behind one button (`FilterSheet`)."
rules:
  - do:
      code: '<ListSearch label="Search name or kind" … />'
      text: "A search label that says what it looks through."
    dont:
      code: '<ListSearch label="Search" … />'
      text: "A search that does not say what it finds."
  - do:
      code: '<ListToolbarEnd><Button>Test all</Button></ListToolbarEnd>'
      text: "Actions on the whole list at the end of the row."
    dont:
      code: '<ListToolbar><Button variant="primary">Add</Button>…'
      text: "The page’s main action in the row: it belongs in the page header."
related:
  - file: List
    note: "the rows below it"
  - file: Select
    note: "the select inside LabelledSelect"
  - file: Page
    note: "the page’s own actions"
---

## ListSearch

The search field of a list: a magnifier in the field, its label for screen readers only, and a button that empties it while something is typed. The page filters the list as the value changes. `size="small"` is for a search in a bar above a result, beside small controls.

## LabelledSelect

A select with its label inside the same frame: the label in the muted text color, a hairline, then the kit’s `Select` without a frame of its own.

## ListToolbarEnd

What acts on the whole list, such as testing all or an export, at the end of the row.

## FilterSheet

The filters of a page behind one button on a phone. The button names the one filter that is set, or their number. It opens a sheet from below with the same controls, and they apply at once.
