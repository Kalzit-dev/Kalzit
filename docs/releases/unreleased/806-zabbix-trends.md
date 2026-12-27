## Improved

- Zabbix: panels with only the latest value of many items load faster, since Kalzit asks for all of
  them at once.
- Zabbix: long time ranges show Zabbix's hourly values where the raw values are no longer kept or are
  too many for the row limit. The panel says so below its drawing, also on public pages. In the query
  editor you choose raw or hourly values yourself, and whether an hour shows its average, minimum or
  maximum. If the role of your API token lists its allowed methods, add `trend.get`.

## Fixed

- Zabbix: when a query matches more values than the row limit, the newest ones stay, not the oldest.

## Checklist for Windows (manual)

- Open a panel with a Zabbix item over 90 days: the line covers the range, and the note below it says
  that it shows hourly averages.
