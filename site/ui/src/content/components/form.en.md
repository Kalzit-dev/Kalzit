---
lead: "Fields under each other with the kit’s gap, sent by Enter or the submit button."
since: "0.9.2"
example: form
accessibility:
  - term: "Keyboard"
    text: "Enter in a field sends the form, if it has `onSubmit`."
  - term: "Errors"
    text: "The app checks and says what is wrong at each `Field`. The browser’s own bubbles never show."
  - term: "State"
    text: "Give `onSubmit` from the start or never. When it comes or goes, the fields are built anew and lose what was typed."
rules:
  - do:
      code: '<Form onSubmit={save}><Field label="Name">…</Field></Form>'
      text: "Labels above the fields, one under the other."
    dont:
      code: '<form className="form"><input /></form>'
      text: "The raw element with the kit’s class."
related:
  - file: FormCard
    note: "settings kept with one Save, on a page"
  - file: Dialog
    note: "`FormDialog` for a form in a dialog"
  - file: SettingRow
    note: "settings that apply at once"
  - file: Field
    note: "a single field"
---

## FormActions

The buttons at the end of a `Form`: the submit button first, then the quieter ones.
