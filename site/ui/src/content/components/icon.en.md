---
lead: "Kalzit’s own icons in one style: a fine stroke on a square grid, round caps, in the current text color. Sizes and motion come from the kit."
example: icon
accessibility:
  - term: "Hidden"
    text: "An icon is hidden from screen readers: the button, link or text next to it says what it means."
  - term: "Color"
    text: "The current text color, so it follows the theme and the state of its control; never the only sign of a state."
  - term: "Small size"
    text: "`size=\"small\"` only for the icons with a simpler drawing of their own; the others are never drawn smaller than the default."
  - term: "Motion"
    text: "`play` plays an icon’s motion once after a change the person caused, never on load, and not when the system asks for reduced motion."
rules:
  - do:
      code: '<IconButton icon="trash" label="Delete" />'
      text: "An icon with words that say what it does."
    dont:
      code: '<button><Icon name="trash" /></button>'
      text: "An icon alone in a button: it has no name."
related:
  - file: IconButton
    note: "a button with only an icon"
  - file: Button
    note: "an icon before or after a label"
---
