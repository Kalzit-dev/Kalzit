## Improved

- Zabbix: panels with only the latest value of many items load faster, since Kalzit asks for all of
  them at once.
- Zabbix: panels and reports show Zabbix's hourly averages where the raw values are no longer kept, and
  for time ranges of 24 hours or more also where they are too many for the row limit. The panel says
  so below its drawing, also on public pages. To keep raw values, choose **Raw values** under
  **Values** in the query; there you also choose hourly values yourself, and whether an hour shows its average, minimum or maximum. If the
  role of your API token lists its allowed methods, add `trend.get`.
- Zabbix: alert rules stay as they are and measure raw values. A rule takes hourly values only when you
  choose them in its query. When a rule reads more raw values than the row limit,
  the message now says what to do.

## Fixed

- Zabbix: when a query matches more values than the row limit, the newest ones stay, not the oldest.

## Checklist for Windows (manual)

- Open a panel with a Zabbix item over 90 days: the line covers the range, and the note below it says
  that it shows hourly averages.
