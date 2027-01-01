---
lead: "A target to drop a file on, or to press and choose one."
since: "0.9.2"
example: file-drop
accessibility:
  - term: "Role and name"
    text: "The whole box is the label of a file input. Label and hint are its name."
  - term: "Keyboard"
    text: "One tab stop; Enter and Space open the browser’s picker."
  - term: "Error"
    text: "`error` stands under the box and is read with it."
  - term: "Limits"
    text: "One file at a time. The file may be of any type and size, so check it yourself."
rules:
  - do:
      code: 'hint="JSON, at most 10 MB"'
      text: "It says before the choice what is taken."
    dont:
      code: 'error="Error 413"'
      text: "A refusal nobody understands."
related:
  - file: FileButton
    note: "a button in a row or a form"
---
