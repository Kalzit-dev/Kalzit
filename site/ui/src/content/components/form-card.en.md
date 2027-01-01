---
lead: "Settings that depend on each other and are kept together with one Save, such as a mail server."
since: "0.9.2"
example: form-card
accessibility:
  - term: "Name"
    text: "`title` is the heading and names the form."
  - term: "Announced"
    text: "`result` says what the last test or save said. It is announced politely, so the text needs no `role` of its own."
  - term: "Phone"
    text: "A `FieldRow` puts its two fields under each other where there is no room."
rules:
  - do:
      code: '<FormCard title="Mail server" actions={<><Button>Test</Button><Button type="submit" variant="primary">Save</Button></>}>'
      text: "Quiet buttons first, Save last."
    dont:
      code: '<FormCard title="Appearance">…<Switch … /></FormCard>'
      text: "Settings that could apply at once. That is a `SettingCard`."
related:
  - file: SettingRow
    note: "settings that apply at once"
  - file: Form
    note: "fields without a card, such as in a dialog"
  - file: FileValuesCard
    note: "values only the file sets"
---

## FieldRow

Two short controls side by side: two `Field`s, or in one `Field` a control and its button. `layout="lead"` gives the first the room the second leaves, such as a host and its port.
