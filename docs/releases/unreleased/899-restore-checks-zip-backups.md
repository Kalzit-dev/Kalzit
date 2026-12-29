## Improved

- `kalzit backup restore` checks the database in Kalzit's own backups before it changes anything, as it
  does for a `.db` file: it refuses a damaged one and one a newer version wrote, and says which stored
  passwords and tokens need another secrets key. The replaced database is kept next to the new one.
- The database a restore replaced is kept as one file with all its changes. The same command puts it
  back.
- `--allow-unreadable-secrets` asks you to set a secrets key first when none is loaded, because Kalzit
  would not start without one.
