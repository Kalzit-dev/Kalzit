---
lead: "One color out of a few, shown as swatches."
since: "0.9.2"
example: swatch-group
accessibility:
  - term: "Name"
    text: "Each swatch has a name, read out and shown as its tooltip. A color alone says nothing to many people."
  - term: "Keyboard"
    text: "Radio buttons: one tab stop, the arrow keys move and choose."
  - term: "Look"
    text: "The chosen swatch has a check on a neutral ground, never a colored ring."
rules:
  - do:
      code: '<SwatchGroup label="Color" options={colors} action={<Button size="small">Own color…</Button>} … />'
      text: "A few named colors, and a way to any other."
    dont:
      code: 'options={[{ value: "1", label: "#6aa3d8", … }]}'
      text: "A hex value as the name."
related:
  - file: ColorInput
    note: "any color"
  - file: Select
    note: "a long list of named colors"
  - file: ChoiceCard
    note: "a choice with a picture and a sentence"
---
