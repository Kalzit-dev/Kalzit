---
lead: "A small dot at the start of a row that shows a state at a glance, beside the word that says it."
since: "0.9.2"
example: status-dot
accessibility:
  - term: "Reading"
    text: "Hidden from screen readers, because the word stands beside it. Where it stands alone, `label` gives it a name."
  - term: "Without colors"
    text: "In the system's forced colors the dot keeps the text color; off or paused stays a ring."
rules:
  - do:
      code: '<StatusDot tone="danger" /> Firing'
      text: "The dot and the word."
    dont:
      code: '<StatusDot tone="danger" />'
      text: "The color alone: not everyone can tell the tones apart."
related:
  - file: Badge
    note: "a state as a short word with a ground"
  - file: StateStrip
    note: "states over time"
---
