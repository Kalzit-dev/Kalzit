## Improved

- Going back to 0.8.9: a Zabbix query set to **Raw values**, **Hourly values (trends)**, **Minimum** or
  **Maximum** shows an error there instead of data. The stored query stays and works again after the
  next update; saving it in 0.8.9 drops the choice. An alert rule with it goes to **Error** there.
- Going back to 0.8.9: let waiting alert messages go out first. One about a value Kalzit could not read is
  not sent there.
- `kalzit backup restore` keeps changes of the replaced database that SQLite cannot read in a file of
  their own next to the kept database, and names it.
- When a restore was interrupted before the plugins or certificates were in their place, Kalzit says so
  at the next start and names the folders set aside. A folder is never there in part.
