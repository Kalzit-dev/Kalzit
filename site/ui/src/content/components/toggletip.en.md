---
lead: "A small info button with a text of a few lines about something next to it: a panel’s description, what a setting does."
example: toggletip
accessibility:
  - term: "Name and description"
    text: "The button is named by `label`; screen readers get the text as its description at all times, from a hidden copy. The floating box is only for the eyes."
  - term: "Showing"
    text: "On hover and on keyboard focus; a press (a tap on a phone) keeps it open until the next press, Escape or the focus leaving (WCAG 1.4.13)."
  - term: "Layer"
    text: "It lies above the whole page, so a card or panel that clips cannot cut it."
rules:
  - do:
      code: '<Toggletip label="About revenue by region">Orders of the last …</Toggletip>'
      text: "A label that says what the text is about."
    dont:
      code: '<Toggletip label="Info">…</Toggletip>'
      text: "Several “Info” buttons on a page that all sound the same."
  - do:
      code: '<Toggletip …>A few lines of text.</Toggletip>'
      text: "Text only."
    dont:
      code: '<Toggletip …><Button>Open</Button></Toggletip>'
      text: "Controls inside: they cannot be reached. That is a `Popover`."
related:
  - file: IconButton
    note: "WithTooltip names a control"
  - file: Popover
    note: "controls in a small box"
  - file: Hint
    note: "text that stays in view"
---
