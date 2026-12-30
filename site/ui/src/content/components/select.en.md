---
lead: "A choice from a list, drawn by Kalzit. Use it inside a Field; for a short fixed list the browser’s own NativeSelect is enough."
example: select
accessibility:
  - term: "Pattern"
    text: "The select-only combobox pattern: the control is a button. Without a search field it keeps the focus while the list is open (`aria-activedescendant`); with one, the focus goes into the search field."
  - term: "Keyboard"
    text: "Arrow keys, Home, End, Page Up and Page Down move. Typed letters jump to a matching option. Enter and Space choose. Tab chooses the active option and moves on. Escape closes without a choice."
  - term: "Search"
    text: "Long lists get a search field above them; `searchable` turns it on or off."
  - term: "On a phone"
    text: "A list of eight or more options opens as a sheet at the lower edge, with rows large enough for a finger."
  - term: "Labels"
    text: "Inside a `Field`, or with `htmlFor` or a wrapping label, as with a native select."
rules:
  - do:
      code: '<Field label="Time zone"><Select value={zone} onChange={setZone}>…</Select></Field>'
      text: "A select with its label, in a field."
    dont:
      code: '<Select value={zone} onChange={setZone}>…</Select>'
      text: "A select without a name: a screen reader hears only the chosen value."
  - do:
      code: '<SegmentedControl … options={[list, cards, graph]} />'
      text: "A few short choices that apply at once: all in view."
    dont:
      code: '<Select …><option>List</option><option>Cards</option></Select>'
      text: "A couple of choices hidden in a list."
related:
  - file: Field
    note: "the label, hint and error around it"
  - file: SegmentedControl
    note: "a few choices side by side"
  - file: Menu
    note: "actions, not values"
---
