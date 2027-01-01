---
lead: "A part of a range with a handle at each end, such as the durations a search keeps."
since: "0.9.2"
example: range-slider
accessibility:
  - term: "Keyboard"
    text: "Two tab stops, each with the keys of a `Slider`. A handle stops at the other one."
  - term: "Name"
    text: "Each end has its own `label` (“From”, “To”) and, where the number says little, its `valueText`."
  - term: "Values"
    text: "It shows no numbers. Put the picture of the data over it and fields for the exact ends beside it."
rules:
  - do:
      code: '<Histogram … /> <RangeSlider min={0} max={500} … />'
      text: "Under a picture of what the range holds."
    dont:
      code: '<Slider … /> <Slider … />'
      text: "Two sliders that know nothing of each other."
related:
  - file: Slider
    note: "one number"
  - file: Calendar
    note: "a range of days"
---
