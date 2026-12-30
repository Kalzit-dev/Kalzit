---
lead: "One of a few choices in a form, each in words, with room for a line about it."
since: "0.9.2"
example: radio
accessibility:
  - term: "Keyboard"
    text: "The group is one tab stop. The arrow keys move and choose."
  - term: "Name"
    text: "`label` names the group. Each radio is named by its own words, its `description` is read after them."
  - term: "Error"
    text: "Hint and error belong to the group and are read with it."
rules:
  - do:
      code: '<RadioGroup label="Export as" value={format} onChange={setFormat}>…</RadioGroup>'
      text: "A few choices that all stay in sight."
    dont:
      code: '<RadioGroup label="Country" …>'
      text: "Two hundred entries. That is a `Select`."
related:
  - file: SegmentedControl
    note: "two to five short values that apply at once"
  - file: Select
    note: "a long list"
  - file: ChoiceCard
    note: "ways that need a sentence or a picture each"
  - file: Checkbox
    note: "several at a time"
---

## RadioGroup

The group: its legend, the chosen `value`, hint and error. `layout="row"` puts short choices side by side, `columns` lays out cards and tiles. A field that belongs to one choice may stand between the radios.
