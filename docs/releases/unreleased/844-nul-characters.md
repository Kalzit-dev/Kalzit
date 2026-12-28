## Fixed

- `kalzit db copy` no longer stops at texts with NUL characters, which PostgreSQL cannot store: it
  leaves the characters out and names the table, the column and how many texts it changed.
- On PostgreSQL, a query with a NUL character is kept in the Explore history again, and searching
  the history for one no longer fails.
