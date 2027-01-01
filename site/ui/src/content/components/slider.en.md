---
lead: "A number from a small range that is judged by what it does, such as the size of a point. The value stands beside it."
since: "0.9.2"
example: slider
accessibility:
  - term: "Keyboard"
    text: "The system’s slider: the arrow keys move by a step, Page Up and Page Down further, Home and End to the limits."
  - term: "Values"
    text: "`valueText` is shown and read instead of the number, where the number says little (a day, a step of a history)."
rules:
  - do:
      code: '<Field label="Point size"><Slider min={1} max={8} … /></Field>'
      text: "The effect is seen while it moves."
    dont:
      code: '<Field label="Timeout"><Slider min={0} max={60000} … /></Field>'
      text: "An exact value out of thousands. Let people type it."
related:
  - file: RangeSlider
    note: "two ends of a range"
  - file: NumberStepper
    note: "a number typed or moved by one"
  - file: SegmentedControl
    note: "a few named values"
---
