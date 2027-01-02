---
lead: "A person’s picture, or their initials in a round badge. With `person` (the id) the initials get one of eight quiet tints, always the same for the same person; a team stays neutral."
example: avatar
accessibility:
  - term: "Next to a name"
    text: "By default it stands next to the written name and is hidden from screen readers, so the name is not read twice."
  - term: "Alone"
    text: "With `alone` it is an image named by `name`, for a row of avatars without their names."
  - term: "Editing and idle"
    text: "The pen of `editing` and the fading of `idle` are not read out: say them in the name or beside it."
rules:
  - do:
      code: '<Avatar name="Mira Okafor" /> <span>Mira Okafor</span>'
      text: "Initials next to the written name."
    dont:
      code: '<Avatar name="Mira Okafor" />'
      text: "Initials alone without `alone`: a screen reader hears nothing."
related:
  - file: List
    note: "rows of people"
  - file: Badge
    note: "a word or count in a pill"
---
