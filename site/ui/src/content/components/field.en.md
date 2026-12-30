---
lead: "A label, its control, a hint and an error, wired together. Put one control inside; the field names and describes it."
example: field
variantNotes:
  - name: FieldLabel
    since: "0.9.2"
    text: "The name of a group with a layout of its own, see below."
  - name: FieldPart
    since: "0.9.2"
    text: "A second control in one field, see below."
accessibility:
  - term: "Name"
    text: "The label names the control inside. The control reads the field through `useFieldControl`, so no `id` has to be passed by hand."
  - term: "Description"
    text: "Hint and error are linked with `aria-describedby`, so a screen reader reads them when the control gets focus."
  - term: "Errors"
    text: "The error sets `aria-invalid` on the control and is read with it. It shows an icon and words, never only a red line."
  - term: "Required"
    text: "`required` sets `aria-required` on the control, so it is announced with it."
rules:
  - do:
      code: '<Field label="Port" error="Enter a number from 1 to 65535."><Input … /></Field>'
      text: "An error that says what to do, at the field it belongs to."
    dont:
      code: '<FormAlert>The port is wrong.</FormAlert>'
      text: "A field’s problem only at the top of the form."
  - do:
      code: '<Field label="Name" hint="Shown in lists."><Input … /></Field>'
      text: "A hint that says what the value is used for."
    dont:
      code: '<Input placeholder="Name" />'
      text: "A placeholder instead of a label. It goes away while typing."
related:
  - file: TextField
    note: "a field and an input in one"
  - file: Select
    note: "a choice from a list inside a field"
  - file: FormAlert
    note: "the form’s own problem"
---

## FieldHint

A hint line in the field’s look, for a control the field cannot wrap, such as a row of controls or a code editor. Give the control `aria-describedby` with its `id`.

## FieldError

An error line in the field’s look, with the icon and the words. It is announced at once unless `announce` is off, for an error that stands from the start. Give the control `aria-describedby` with its `id`.

## FieldGroup

A field of several controls, such as a list of check boxes or a time and its unit. A fieldset without a frame: its legend names the group, and hint and error describe the group. Each control inside keeps its own name.

## Input

A text input in the kit’s look. Inside a `Field` it is labelled and described by it. `mono` for code, keys and addresses.

## Textarea

A text input over several lines in the kit’s look.

## NativeSelect

The browser’s own select in the kit’s look, for short fixed lists, such as a page size. Longer or searchable lists use `Select`.

## FieldLabel

The name of a group with a layout of its own, in the look of a field’s label: a `legend` in a fieldset, or a `span` for `aria-labelledby`.

## FieldPart

A second control in one `Field`, such as “Add another” under a select. It has an id and a name of its own, so the field’s label stays with the first.
