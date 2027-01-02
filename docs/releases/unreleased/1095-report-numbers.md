## Fixed

- Report PDFs write numbers as the panels do: 1,234.56 is no longer 1,235, a very small number is no
  longer 0, and a large whole number keeps every digit.
- In report PDFs, a chart over values that lie very close together no longer repeats one axis label,
  and a time axis over two to three days names each day once.
- A line chart in a report PDF draws a single value, or one between two gaps, as a point.
- "Last" in a report PDF's stat, gauge, bar gauge and pie is the value with the latest time where the
  result has a time field, as in the panels. It was the last row's value before, so a query that
  answers with the newest row first now gives another number. A time field goes before a date field.
- A pie over numbers that are not above zero says so in a report PDF, instead of "No data in the time
  range".
- Days and times under the bars of a German report PDF are written the German way.
- A report says in German too why a panel is not in the files, where it was English before.
