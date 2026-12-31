---
lead: "Several values out of a list: a button with a summary that opens a menu of checkboxes."
since: "0.9.2"
example: multi-select
accessibility:
  - term: "Keyboard"
    text: "The arrow keys move, Space or Enter toggles and the menu stays open, Escape or Tab closes it. A long list has a search."
  - term: "Limits"
    text: "An entry with a `disabledReason` stays reachable and its reason is read. Reaching `max` is announced."
  - term: "Phone"
    text: "A long list opens as a sheet from below."
rules:
  - do:
      code: '<MultiSelect label="Data sources" max={2} maxHint="At most 2 sources." … />'
      text: "A limit that is said in words."
    dont:
      code: '<MultiSelect label="Status" options={onAndOff} … />'
      text: "Two entries. Two `Checkbox`es show them without a menu."
related:
  - file: Select
    note: "one value"
  - file: Checkbox
    note: "a few that all stay in sight"
  - file: TagInput
    note: "values that are typed freely"
  - file: Combobox
    note: "a search whose hits do something"
---
