## Fixed

- `kalzit db copy` no longer stops at texts with NUL characters, which PostgreSQL cannot store: it
  leaves the characters out and names the table, the column and how many texts it changed.
- On PostgreSQL, a query with a NUL character is kept in the Explore history again, and no search
  fails any more when its text contains one.
- Restoring a backup: when a power cut or a stop interrupts it before the restored database is in
  place, the next start keeps the old database with its latest changes. When it is not certain
  which database is in place, Kalzit does not start and says what to do. See
  [Backup and restore](../../guide/backup.md).
- `kalzit update rollback --restore-database` no longer runs next to a starting server.
