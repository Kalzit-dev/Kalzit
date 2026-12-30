---
lead: "One figure that sums up a page above its list: what it counts, the value, and a line that explains it. Tiles stand side by side in FigureTiles."
example: figure-tile
accessibility:
  - term: "Reading"
    text: "Label, value and note are read in that order, as text; the tile is no button."
  - term: "Group"
    text: "`FigureTiles` is a named list where `label` is given and the heading above does not name it."
  - term: "Long values"
    text: "A label that is cut shows whole in its title; `small` sets a value that is a date or a sentence a step smaller."
rules:
  - do:
      code: '<FigureTile label="Expire soon" value="2" note="within 7 days" />'
      text: "A number with what it counts and why it matters."
    dont:
      code: '<FigureTile label="" value="2" />'
      text: "A number without saying what it counts."
  - do:
      code: '<FigureTiles>… a few tiles …</FigureTiles>'
      text: "A few figures that sum up the page."
    dont:
      code: '<FigureTiles>… a tile per record …</FigureTiles>'
      text: "Tiles as a list of records: that is a `List` or a `Table`."
related:
  - file: Card
    note: "a box for settings, rows or facts"
  - file: Badge
    note: "a count in a row"
---

## FigureTiles

A row of figure tiles above a page’s list. `narrow` keeps the tiles in one row in a narrow column.
