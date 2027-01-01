---
lead: "What was done, one step after the other: schema read, query run, answer written."
since: "0.9.2"
example: step-list
accessibility:
  - term: "Reading"
    text: "Each step says its state in a word before its title. The sign alone would say nothing."
  - term: "Announced"
    text: "`live` announces new steps politely. Leave it out where the page announces them itself."
  - term: "State"
    text: "Details fold open. Those of a failed step are open from the start."
rules:
  - do:
      code: '<Step status="done" title="Schema read" meta="3 tables, 0.2 s" />'
      text: "Facts set once, when the step is done."
    dont:
      code: 'meta={`${seconds} s`}'
      text: "A running clock. In a `live` list every tick reads the step again."
related:
  - file: Progress
    note: "how far one thing is"
  - file: StateStrip
    note: "states over time"
  - file: FactList
    note: "facts without an order"
---

## Step

One step: its `status`, its words, quiet facts after them and, as children, details that fold open.
