---
lead: "The layer under every tooltip of the kit: fixed above everything, placed from an anchor, so neither the panel it belongs to nor a neighbour can clip or cover it."
example: floating-tooltip
accessibility:
  - term: "Hidden from screen readers"
    text: "The tooltip is only for the eyes. Its owner gives the same words another way: a control’s name, or a chart’s live region."
  - term: "Placement"
    text: "Placed from `anchor` after every render, when the owner calls `place` (the pointer moved), and when the page scrolls or the window changes size. `null` hides it."
  - term: "Anchors"
    text: "A point with a gap (the pointer over a chart), or a control it names, below or before it as room allows."
rules:
  - do:
      code: 'tooltip.current?.place();'
      text: "Ask for a new place when the pointer moves, without a render."
    dont:
      code: 'setPoint({ x, y });'
      text: "A render for every pointer move over a chart."
  - do:
      code: '<IconButton icon="trash" label="Delete" />'
      text: "For a control’s name, the kit’s own tooltips."
    dont:
      code: '<FloatingTooltip …>Delete</FloatingTooltip>'
      text: "A tooltip of your own for a button: that is `IconButton` or `WithTooltip`."
related:
  - file: IconButton
    note: "a button whose label is its tooltip"
  - file: Toggletip
    note: "an info text that can stay open"
---
