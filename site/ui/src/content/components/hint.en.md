---
lead: "Muted, smaller text: a short explanation under a group of controls, a note in a dialog, the line of an empty list."
example: hint
accessibility:
  - term: "Role"
    text: "A plain paragraph, read where it stands."
  - term: "Description"
    text: "A field’s own hint goes in `Field hint`, which links it to the control. Give a Hint an `id` where a control outside a field points at it with `aria-describedby`."
  - term: "Hints about keys"
    text: "`keyboardOnly` leaves out a hint such as “Ctrl+Enter runs” on a touch screen."
rules:
  - do:
      code: '<Field label="Name" hint="Shown in lists.">'
      text: "A field’s hint in the field, linked to its control."
    dont:
      code: '<Input … /><Hint>Shown in lists.</Hint>'
      text: "A hint next to a control that does not know about it."
related:
  - file: Field
    note: "hints linked to a control"
  - file: Notice
    note: "a message that needs attention"
---
