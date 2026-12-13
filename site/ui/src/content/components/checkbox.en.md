---
lead: "A yes or no that a form saves, with its label as the target. For a setting that applies at once, use a Switch."
example: checkbox
accessibility:
  - term: "Role and name"
    text: "One native `input type=\"checkbox\"`, named by its label. `description` is linked with `aria-describedby`."
  - term: "Keyboard"
    text: "Space toggles it, as with every check box."
  - term: "Target"
    text: "The label is part of the target, so the whole line can be clicked."
  - term: "Mixed"
    text: "`indeterminate` shows the mixed state and is read as such, for a box over a list where some are checked."
  - term: "Look"
    text: "The system’s box in the text color, never the accent."
rules:
  - do:
      code: '<Checkbox label="Send a test mail" checked={test} onChange={toggle} />'
      text: "A choice that is saved with the form."
    dont:
      code: '<Checkbox label="Dark mode" onChange={applyNow} />'
      text: "A setting that applies at once: that is a `Switch`."
related:
  - file: Switch
    note: "an on/off setting that applies at once"
  - file: Field
    note: "FieldGroup for a list of check boxes"
---
