## Fixed

- Report PDFs write very small numbers as they are instead of 0, also at the axis of a chart.
- In report PDFs, a chart over values that lie very close together no longer repeats one axis label,
  and a time axis over two to three days names each day once.
- A line chart in a report PDF draws a single value, or one between two gaps, as a point.
- "Last" in a report PDF's stat, gauge, bar gauge and pie is the value with the latest time where the
  result has a time field, as in the panels. It was the last row's value before, so a query that
  answers with the newest row first now gives another number. A time field goes before a date field.
- A pie over numbers that are not above zero says so in a report PDF, instead of "No data in the time
  range".
