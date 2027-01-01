---
lead: "One setting that applies at once: its name and what it does on the left, its control on the right, and what applies right now below."
since: "0.9.2"
example: setting-row
accessibility:
  - term: "Name"
    text: "The row’s label names the control, its help and its state describe it."
  - term: "Announced"
    text: "“Saving…” and “Saved” are announced politely. Give `state={null}` before that, so the place for the text is already there."
  - term: "Error"
    text: "`error` marks the control invalid. With `inEffect` the row says which value still applies."
  - term: "Phone"
    text: "A control with a `width` goes under the text; a switch stays beside it."
rules:
  - do:
      code: 'state={{ kind: "changed", defaultText: "30 days", onReset: reset }}'
      text: "The state in words, with a way back."
    dont:
      code: '<Badge>Changed</Badge> <Switch … />'
      text: "A badge beside the control for what the row already says."
related:
  - file: FormCard
    note: "settings that depend on each other, with one Save"
  - file: FileValuesCard
    note: "values only the file or the environment sets"
  - file: Switch
    note: "the control for on and off"
---

## SettingRows

Rows without a card, where a frame is already there, such as in a dialog or a tab.

## SettingCard

The card around a group of rows, with a title, one sentence for all of them and a quiet footnote.
