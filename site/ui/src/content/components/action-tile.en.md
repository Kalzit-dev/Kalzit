---
lead: "An action as a tile, icon over name, among others of its kind: the visualizations a new panel can start with."
since: "0.9.2"
example: action-tile
accessibility:
  - term: "Role and name"
    text: "A button, named by `label`. The icon is decoration."
  - term: "Keyboard"
    text: "Each tile is a tab stop; Enter and Space start it."
  - term: "Long texts"
    text: "A long name is cut in a narrow tile and stands whole in its tooltip."
rules:
  - do:
      code: '<ActionTile icon="table" label="Table" onClick={addTable} />'
      text: "A tile that does something at once."
    dont:
      code: '<ActionTile icon="table" label="Table" aria-pressed />'
      text: "A choice that stays chosen. That is a `PictureTile` or a `ChoiceCard`."
related:
  - file: ChoiceCard
    note: "one of a few that stays chosen"
  - file: Button
    note: "a single action"
  - file: RowButton
    note: "many actions under each other"
---
