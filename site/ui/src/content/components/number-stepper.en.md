---
lead: "A whole number that is typed or moved by one: minus, field, plus."
since: "0.9.2"
example: number-stepper
accessibility:
  - term: "Keyboard"
    text: "Typing and the arrow keys change only the text; the number counts on Enter or when the field is left. Enter does not send the form around it."
  - term: "Limits"
    text: "A number outside `min` and `max` becomes the nearest one. At a limit the button keeps the focus."
  - term: "Name"
    text: "The buttons say what they change: “Height: less”."
rules:
  - do:
      code: '<NumberStepper lessLabel="Height: less" moreLabel="Height: more" … />'
      text: "A small number, often changed by one."
    dont:
      code: '<NumberStepper lessLabel="Port: less" … />'
      text: "A port. Nobody moves it by one, so an `Input` or a `NumberInput` is enough."
related:
  - file: Slider
    note: "a number judged by what it does"
  - file: Field
    note: "an `Input` for numbers someone knows"
---

## NumberInput

The field alone, with the same rules for typing, for a whole number that is only typed.
