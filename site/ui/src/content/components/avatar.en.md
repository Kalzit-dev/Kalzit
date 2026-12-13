---
lead: "A person’s or team’s initials in a round neutral badge, where there is no picture. The tint is the same for everyone, never a color per person."
example: avatar
accessibility:
  - term: "Next to a name"
    text: "By default it stands next to the written name and is hidden from screen readers, so the name is not read twice."
  - term: "Alone"
    text: "With `alone` it is an image named by `name`, for a row of avatars without their names."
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
