# Additions

Migrations that only add tables of their own. They are counted apart from the ones in the folder
above, in the table `_kalzit_additions`. The release before does not know that table and the new
ones, and opens the database as if they were not there: an update that brings only additions goes
back without a backup, and servers of both versions can use one PostgreSQL database. New tables come
this way since the owner's decision of 2026-12-30.

**Never for blocks, revocations or limits**, or anything else the release before would have to respect.
It does not read the table, so after going back a blocked person would get in and a revoked right would
count again, without a word. Such a thing is a migration in the folder above.

What an addition may do; a test holds the files to it (`server/src/db.rs`):

- `CREATE TABLE IF NOT EXISTS`, and `CREATE INDEX IF NOT EXISTS` on a table of an addition. It never
  changes, fills or drops a table of the folder above.
- `ALTER TABLE ... ADD COLUMN` on a table of an earlier addition, when the column may be null or has a
  default: a version that does not know it still writes rows.
- Every reference to another table stands at its column and has `ON DELETE CASCADE` or
  `ON DELETE SET NULL`: the release before deletes a person or an organization without knowing what
  refers to it. `SET NULL` never on a column that is `NOT NULL` or that a `CHECK` of the table names;
  the release before could not delete the person.
- Its first line is `-- After migration 00NN.`: the newest one of the folder above when it was written.
  The two folders run in this order on every database, a new one or an upgraded one.

What no test sees:

- Whether the table holds something of the rule above. The review asks for it.
- What the new tables hold is not shown while the release before runs, and is there again after the
  next update. `kalzit db copy` of the release before refuses a database with tables it does not know.

## Changing a table later

An addition is never changed after its release. A new column that may be missing is an addition of its
own. Everything else (a column to rename, drop or require, a new `CHECK`) is a migration in the folder
above, which ends the way back to the release before as any other. It finds the table as the additions
before it left it: they name an earlier migration, so they have run, also on a new database. An
addition after it names it, or a later one.

Numbers start at 0001 and are the additions' own. `node src/cli.ts next-migration
--addition` in `tools/devgen` gives the next free one.
