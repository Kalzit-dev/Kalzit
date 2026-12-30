---
lead: "A month of days to pick one from, for a single day or the end of a range."
since: "0.9.2"
example: calendar
accessibility:
  - term: "Keyboard"
    text: "Three tab stops: the two month buttons, and the days as one. In the days, the arrow keys move by a day or a week, Page Up and Page Down by a month, with Shift by a year, Home and End to the ends of the week. Enter or Space picks."
  - term: "Reading"
    text: "Each day is read with its weekday and whole date; today and the chosen days are named as such."
  - term: "Limits"
    text: "Days before `min` and after `max` are off, and no key goes past them."
rules:
  - do:
      code: '<Popover …><Calendar … /></Popover>'
      text: "Next to a field, so a known date can still be typed."
    dont:
      code: '<input type="date" />'
      text: "The browser’s own picker, which looks different everywhere."
related:
  - file: Popover
    note: "the box it usually opens in"
  - file: RangeSlider
    note: "a part of a range of numbers"
---
