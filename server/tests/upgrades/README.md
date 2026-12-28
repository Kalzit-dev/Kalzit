# States of released versions

`states/<version>/` holds what a released Kalzit left in its database, for the upgrade tests in
`server/tests/upgrades.rs`. They load each state into a SQLite and a PostgreSQL database, let the
current code upgrade it and check that nothing is lost or changed in meaning.

- `rows.jsonl`: every row of every table, one per line, with the release's own migration table.
- `facts.json`: when it was made, the ids of the records, the plain text of every stored secret,
  and what the release answered to each person (rights included).

All of it is made up. The secrets key is 32 bytes of the value 7 and protects nothing.

## Why stored, and not made in each run

A released version never changes, so its state is made once. Stored as text it is small, needs no
download of old programs (more than 100 MB each), runs on Windows and offline, and a review sees
what is in it. The release itself makes it, so it holds what that version really wrote, not what
today's code believes it did.

A state is made on SQLite. The same job then copies it to PostgreSQL with the release's own
`kalzit db copy`, compares every row and asks the release the same questions there. So the same
rows stand for both databases.

0.6.0 to 0.8.8 are the versions around the migrations that rewrite data: 0047 (0.7.2), 0052
(0.7.5), 0060 and 0066 (0.8.5), 0071 (0.8.8).

## Adding a release

From 0.8.8 on every release needs a state: `every_release_has_its_state` fails in the pull request
of the next release until it is there. On Linux x64 with Node 24, `gh`, `psql` and a PostgreSQL
server (a job on GitHub with a `postgres` service does):

    UPGRADE_POSTGRES=postgres://user:password@localhost:5432 \
      server/tests/upgrades/make.sh server/tests/upgrades/states 0.9.0

`make.mjs` fails when a table has no row. A new table that people fill gets its record in `seed`
there, through the API; one that needs a second system (an identity provider, a plugin) gets rows
in `rows.mjs`. A stored state is never edited or made again.
