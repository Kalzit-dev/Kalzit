---
lead: "A short word or count in a pill: a fact about a row, a count, a state. It is text, read where it stands."
example: badge
variantNotes:
  - name: BadgeButton
    since: "0.9.2"
    text: "A badge that is a button, see below."
accessibility:
  - term: "Reading"
    text: "Its words are read where they stand; it is no button and no live region."
  - term: "Tones"
    text: "`danger` and `warning` only for a state that is a problem, as a tinted fill with its word. The word carries the meaning; the tint is never the only sign."
  - term: "Icons"
    text: "Only icons with a drawing of their own for the small size."
rules:
  - do:
      code: '<Badge tone="danger">Firing</Badge>'
      text: "A problem, named in a word."
    dont:
      code: '<Badge tone="danger" />'
      text: "A red dot without a word."
  - do:
      code: '<Badge tone="quiet">12</Badge>'
      text: "A count that is not the point of the row: quiet."
    dont:
      code: '<Badge tone="warning">12</Badge>'
      text: "A warning tint for a plain count."
related:
  - file: Tag
    note: "a value, often removable"
  - file: Notice
    note: "a message in the page"
---

## BadgeList

Badges side by side that wrap, as a named list, such as a team’s roles.

## BadgeItem

One entry of a `BadgeList`, in the tones of a `Badge`.

## BadgeButton

A badge that opens what it stands for: the alerts behind “Firing”, the rows behind “×12”. `target` says where it stands (`pad` in a table’s row, `text` beside text, `control` beside controls); `bare` takes the pill away for a calm note in a header. A value that filters is a `Tag`.
