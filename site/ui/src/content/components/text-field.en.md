---
lead: "A labelled text input in one: a Field around an Input. Use it for the plain case; build a Field yourself when the control is anything else."
example: text-field
accessibility:
  - term: "Name and description"
    text: "The label names the input; hint and error are linked with `aria-describedby` and read when it gets focus."
  - term: "Errors"
    text: "An error sets `aria-invalid`. The words say what to do, and an icon stands next to them."
  - term: "Value"
    text: "Controlled: the page keeps `value` and gets every change through `onValueChange`."
rules:
  - do:
      code: '<TextField label="Title" hint="Up to 80 characters." … />'
      text: "A rule the value must follow, said before it is broken."
    dont:
      code: '<TextField label="Title" error="Invalid input." … />'
      text: "An error that does not say what is wrong or what to do."
related:
  - file: Field
    note: "label, control, hint and error for any control"
  - file: Select
    note: "a choice from a list"
---
