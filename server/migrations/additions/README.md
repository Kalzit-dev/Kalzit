# Additions

Migrations that only add tables of their own, run after the ones in the folder above and counted
apart from them, in the table `_kalzit_additions`. The release before does not know that table and
the new ones, and opens the database as if they were not there: an update that brings only additions
goes back without a backup, and servers of both versions can use one PostgreSQL database.

- An addition creates tables and their indexes, and nothing else. It never changes, fills or drops a
  table of the folder above, and an index is only on a table of an addition.
- Every reference to another table has `ON DELETE CASCADE` or `ON DELETE SET NULL`: the release
  before deletes a person or an organization without knowing what refers to it.
- What the new tables hold is not seen while the release before runs, and is there again after the
  next update. `kalzit db copy` of the release before refuses a database with tables it does not know.
- An addition is never changed after its release. A later change to its tables is an addition of its
  own when the release before can live with it, else a migration in the folder above. Those run first:
  one that changes a table of an addition has to work without it on a new database.

Tests hold the files to the first two rules (`server/src/db.rs`). Numbers start at 0001 and are the
additions' own.
