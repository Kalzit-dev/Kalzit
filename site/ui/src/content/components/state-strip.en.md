---
lead: "States over time as one thin strip, such as when an alert rule fired. Each stretch has the color of its state."
example: state-strip
accessibility:
  - term: "In words"
    text: "The colors are drawn for the eye only. Every stretch has a `text` with its state and its time, and a screen reader reads them one after the other."
  - term: "Keyboard"
    text: "The strip shows and does nothing, so it takes no focus."
  - term: "Colors"
    text: "The tones come from the state tokens and follow the theme: `danger`, `warning`, `success`, `muted` for no data, `none` for an empty stretch."
rules:
  - do:
      code: 'text: "Firing from 15:59 to 16:20"'
      text: "The state and the time of the stretch in words."
    dont:
      code: 'text: "danger"'
      text: "The name of the color: it says nothing about what happened."
  - do:
      code: '<Row title="Queue too long" detail={<Badge tone="danger">Firing</Badge>} />'
      text: "Next to the strip, say the state of now with a word."
    dont:
      code: '<StateStrip segments={[now]} … />'
      text: "A strip with a single stretch: that is a `Badge`."
related:
  - file: Badge
    note: "the state of now, as a word"
  - file: Progress
    note: "how far something has come"
---
