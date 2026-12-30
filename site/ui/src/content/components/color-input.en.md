---
lead: "Any color: the browser’s picker and a hex field that stay in step."
since: "0.9.2"
example: color-input
accessibility:
  - term: "Name"
    text: "`pickerLabel` names the picker, `hexLabel` the field. With `labelled` both are shown."
  - term: "Keyboard"
    text: "Two tab stops: the picker, then the hex field."
  - term: "Error"
    text: "A wrong text is named under the fields and announced politely. While the text is not a full color, `onChange` gets `null` and says whether it is empty or wrong."
rules:
  - do:
      code: 'status={({ color, invalid }) => invalid ? { text: "Six digits, like #6aa3d8.", problem: true } : { text: contrastText(color) }}'
      text: "A line that names a wrong text first, else says how well text can be read on the color."
    dont:
      code: '<input type="color" />'
      text: "The browser’s picker alone, where no value can be typed or pasted."
related:
  - file: SwatchGroup
    note: "one color out of a few with names"
---
