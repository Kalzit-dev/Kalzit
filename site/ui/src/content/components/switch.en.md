---
lead: "An on/off setting that applies at once. It has no words of its own; the row it stands in names it."
example: switch
accessibility:
  - term: "Role and name"
    text: "One native `input type=\"checkbox\"` with `role=\"switch\"`. Name it with `aria-labelledby` (the row’s label) or `aria-label`."
  - term: "Keyboard"
    text: "Space switches it."
  - term: "State"
    text: "Read as on or off. The knob’s place shows it, not a color alone."
rules:
  - do:
      code: '<span id="weekends">Show weekends</span><Switch aria-labelledby="weekends" … />'
      text: "The row’s words name the switch."
    dont:
      code: '<Switch checked={on} onChange={toggle} />'
      text: "A switch without a name: a screen reader hears only “switch, on”."
  - do:
      code: '<Switch … onChange={(event) => save(event.target.checked)} />'
      text: "It applies at once, with undo where the setting matters."
    dont:
      code: '<Switch … /> … <Button>Save</Button>'
      text: "A switch that waits for Save: that is a `Checkbox`."
related:
  - file: Checkbox
    note: "a choice a form saves"
  - file: SegmentedControl
    note: "a choice of a few values"
---
