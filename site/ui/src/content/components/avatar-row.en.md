---
lead: "People side by side, overlapping, for who is here now. What does not fit is “+n”."
since: "0.9.2"
example: avatar-row
accessibility:
  - term: "Keyboard"
    text: "Every avatar and “+n” is a tab stop; a press opens the list of everyone, which `onOpen` shows."
  - term: "Screen reader"
    text: "The row is a group named by `label`; each button says the name and the `detail`. Nothing is read out when someone comes or goes."
  - term: "Motion"
    text: "A new one slides in and who leaves fades; nothing moves for who asked for less motion."
rules:
  - do:
      code: 'detail="editing since 14:02"'
      text: "What the person does, in words: the pen alone is not read out."
    dont:
      code: 'detail=""'
      text: "A pen or a faded picture that only the eye can tell."
related:
  - file: Avatar
    note: "one person"
  - file: Popover
    note: "the list of everyone"
---
