---
lead: "A button that opens the browser’s file picker, for a row or a form."
since: "0.9.2"
example: file-button
accessibility:
  - term: "Role and name"
    text: "A button, named by its words. The file input behind it is not shown and not read."
  - term: "Keyboard"
    text: "Enter and Space open the picker; afterwards the focus is on the button again."
  - term: "Limits"
    text: "`accept` only filters what the picker shows. Any file can still be chosen, so check it yourself."
rules:
  - do:
      code: '<FileButton accept=".png,.svg" onFile={check}>Replace logo</FileButton>'
      text: "Words that say what the file is for."
    dont:
      code: '<input type="file" />'
      text: "The browser’s own control, which looks different everywhere."
related:
  - file: FileDrop
    note: "a large target that also takes a dropped file"
  - file: Button
    note: "any other action"
---
