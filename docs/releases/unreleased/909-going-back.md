## Improved

- Going back to 0.8.9: a Zabbix query set to **Raw values**, **Hourly values (trends)**, **Minimum** or
  **Maximum** shows an error there instead of data. The stored query stays and works again after the
  next update; saving it in 0.8.9 drops the choice.
- `kalzit backup restore` keeps changes of the replaced database that SQLite cannot read in a file of
  their own next to the kept database, and names it.
- When a restore left plugins or certificates aside and none are in their place, Kalzit names the
  folders at the next start.
