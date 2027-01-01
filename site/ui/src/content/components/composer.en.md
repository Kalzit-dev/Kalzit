---
lead: "Writing a message to send: a field that grows with its text, a row of choices and one round button."
since: "0.9.2"
example: composer
accessibility:
  - term: "Keyboard"
    text: "Enter sends, Shift+Enter starts a new line. Escape in the field stops a running answer."
  - term: "Completing"
    text: "`suggestions` puts a list under the box for the word at the caret (people after \"@\"). The focus stays in the field; the arrow keys, Enter and Escape belong to the list while it is open."
  - term: "One line"
    text: "With `compact` it is one line until the field has the focus or a text: for an answer under what it answers. `lead` shows before it who writes."
  - term: "Focus"
    text: "Send and Stop are one button, so the focus stays on it when an answer starts and ends."
  - term: "State"
    text: "With `disabledReason` the field stays writable, and the button says why nothing can be sent."
rules:
  - do:
      code: 'disabledReason="You have no requests left today."'
      text: "It says why, and what was typed stays."
    dont:
      code: '<Textarea disabled={busy} /> <Button>Send</Button>'
      text: "A field that goes off while an answer runs."
related:
  - file: Combobox
    note: "`useCombobox` and `ComboboxList`, for `suggestions`"
  - file: Field
    note: "a `Textarea` in a form"
  - file: InputWithButton
    note: "an input with a small action inside"
---
