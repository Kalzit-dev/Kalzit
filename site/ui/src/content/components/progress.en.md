---
lead: "How far a long task has come: a thin neutral bar in a pill, never an accent fill. Without a value it shows that the task runs."
example: progress
accessibility:
  - term: "Role and name"
    text: "The browser’s own `<progress>`, so screen readers read its value. `label` names it; a bar alone says nothing."
  - term: "Unknown value"
    text: "Left out while the size is not known: the bar then has no value, and screen readers say it runs without one."
rules:
  - do:
      code: '<Progress value={40} label="Downloading the backup" />'
      text: "A name that says what is running."
    dont:
      code: '<Progress value={40} label="Progress" />'
      text: "A name that only repeats what a bar is."
related:
  - file: Skeleton
    note: "content that is still loading"
  - file: Button
    note: "loading, for the action that started it"
---
