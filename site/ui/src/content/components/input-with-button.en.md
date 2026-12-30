---
lead: "An input with one small action inside its frame: show a hidden value, clear the text."
since: "0.9.2"
example: input-with-button
accessibility:
  - term: "Keyboard"
    text: "Two tab stops: the input, then the button. The focus stays on the button after a press."
  - term: "Name"
    text: "`buttonLabel` stays the same in both states; `pressed` says whether it is on."
  - term: "Long texts"
    text: "The text never runs under the button."
rules:
  - do:
      code: '<InputWithButton icon="eye" buttonLabel="Show the code" pressed={shown} … />'
      text: "One action that belongs to the text in the field."
    dont:
      code: '<InputWithButton icon="send" buttonLabel="Save" … />'
      text: "The form’s own button. It stands under the fields."
related:
  - file: Field
    note: "the plain input, and the label around both"
  - file: Composer
    note: "writing a message to send"
  - file: FormCard
    note: "`FieldRow` for a button beside a field"
---
