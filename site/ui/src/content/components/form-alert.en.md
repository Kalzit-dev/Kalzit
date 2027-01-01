---
lead: "The place for a form’s own problem, such as a failed save. Keep it in the form; the message shows in it when there is one."
example: form-alert
accessibility:
  - term: "Live region"
    text: "A `role=\"alert\"` region that stays in the page while the form is visible, because screen readers announce only changes inside a region that already exists."
  - term: "Message"
    text: "Shown as a danger `Notice` only when there is something to say; empty otherwise."
rules:
  - do:
      code: '<FormAlert>{saveError}</FormAlert>'
      text: "Always rendered; its content comes and goes."
    dont:
      code: '{saveError && <FormAlert>{saveError}</FormAlert>}'
      text: "Rendered only with an error: a screen reader may not announce it."
  - do:
      code: '<Field label="Port" error="Enter a number from 1 to 65535.">'
      text: "A field’s own problem at the field."
    dont:
      code: '<FormAlert>The port is wrong.</FormAlert>'
      text: "Every field’s problem collected at the top."
related:
  - file: Field
    note: "the problem of one field"
  - file: Notice
    note: "the message inside it"
---
