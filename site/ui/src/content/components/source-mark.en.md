---
lead: "The logo of a data source’s type, or its glyph, in a small tile."
since: "0.9.2"
example: source-mark
accessibility:
  - term: "Name"
    text: "Beside the source’s name it is decoration. Where it stands alone, `label` is read out."
  - term: "Look"
    text: "Logos keep their brand color on a light tile. In the high contrast theme they take the text color."
rules:
  - do:
      code: '<SourceMark type="postgres" size="small" /> Orders'
      text: "Decoration beside a name."
    dont:
      code: '<SourceMark type="postgres" />'
      text: "Alone and without `label`: nobody can read it out."
related:
  - file: Icon
    note: "the drawings of the kit"
  - file: Avatar
    note: "a person"
---
