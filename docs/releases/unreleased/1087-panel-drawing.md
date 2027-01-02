## Improved

- Column filters in tables find the text a cell shows, also a formatted number or a date, and a
  comparison takes a number as you write it (`>1,234.5`, in German `>1.234,5`).
- A gauge makes a long number smaller, and a heatmap gives the names of its rows more room, so that
  no digit is cut off.
- "Last" in stat, gauge, bar gauge and pie is the value with the latest time where the result has a
  time field, as in a time series and in alert rules, and the trend line of a stat runs in time
  order. It was the last row's value before, so panels over a query that answers with the newest row
  first now show another number.
- Panels go by the time field where a result has both a date and a time field, whichever comes
  first, as alert rules do.

## Fixed

- A time series whose query answers with the newest row first showed wrong values in the tooltip, in
  the legend and when read with the keyboard.
- Numbers that lie very close together (0.3 and 0.1 + 0.2, times in nanoseconds) no longer freeze the
  page in time series and XY charts.
- A histogram with a decimal bucket size counted some values in the bucket beside their own; the
  heatmap did the same at the borders of its rows.
- Very small numbers were shown as 0 or with one digit in tables, their footers and single values.
- The count axis of a histogram has lines at whole counts only.
- A map over documents was empty when the first document had no coordinates. Documents with
  coordinates and documents with a country now stand on one map.
- XY charts draw the points at their edges whole, and a single point stands in the middle.
- A trend over a single row, or with a value between two gaps, draws its point.
- The last names below a histogram and a status history are no longer cut.
- A pie chart over negative numbers says that no slice has a value above zero.
- A small graph that is grouped by label by choice no longer says it has more than 2,000 nodes.
- A narrow trace panel leaves room for its bars.
