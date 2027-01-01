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

From 0.8.8 on every published release needs a state. Make it right after the release is published:

1. Run the workflow `Upgrade state` on the release's tag, not on `main`:

       gh workflow run upgrade-state.yml --ref v0.9.0

   The scripts of the tag fit the release; those on `main` may already name tables it does not have,
   so the workflow refuses `main`. When the scripts of the tag have a fault, make a branch from the
   tag, fix them there and run the workflow on it with `-f version=0.9.0`.
2. Put the folder `<version>` of its artifact `states` into `states/`, add the version to `STATES` in
   `upgrades.rs`, and open a pull request. The fast gate runs the upgrade tests on it.

The unit test `every_published_release_has_its_upgrade_state` (`server/src/db.rs`) asks for it. It
runs with every pull request and looks at the releases older than the version in
`server/Cargo.toml`, so it fails in the pull request that raises the version, before that merges:
the pull request of 0.9.1 needs the state of 0.9.0. It never asks for the version being released,
whose program does not exist yet. A version that got release notes but was never published goes
into `NEVER_PUBLISHED` there, with the reason.

Without the workflow, on Linux x64 with Node 24, `gh`, `psql` and a PostgreSQL server:

    UPGRADE_POSTGRES=postgres://user:password@localhost:5432 \
      server/tests/upgrades/make.sh server/tests/upgrades/states 0.9.0

## Going back to the release before

An update may go back to the release before without restoring a backup only while both have the same
migrations: a release refuses a database with one it does not know. A migration that leaves no way
back is agreed on before it is written and named in the release notes.
`an_update_can_go_back_to_the_release_before` (`upgrades.rs`) fails until it is listed in
`WITHOUT_A_WAY_BACK`.

A change that only adds tables needs none of this: it is an addition (`server/migrations/additions`,
with its rules in the README there), which the release before does not see.

`make.mjs --binary NEW --version X.Y.Z --out DIR --postgres URL --back OLD` proves the rest with the
programs themselves: the new one fills the databases, then the old one starts on them and must give
the same answers. It is part of every release (`docs/process.md`), on Linux x64 with Node 24, `psql`
and an empty PostgreSQL database.

### New fields and values in stored JSON

Much of what people make is stored as JSON: dashboards, saved analyses, alert rules, contact points,
reports, the settings of data sources. A new field or value there needs no migration, and still the
release before may refuse it, or read the whole value as empty and store that on the next save. Two
checks look for it:

- The unit tests in `server/src/stored_forms.rs` compare the types of the stored JSON with
  `stored-forms.txt`, the fields and values the published releases know. A new one fails until `NEW`
  names it with what the release before does with it. Choose a form it can still read the rest of. The
  pull request that raises the version after a release moves the lines from `NEW` into the file; the
  failing test lists them. The file holds published releases only, and the release check compares it
  with the sources of the release before:

      before=$(mktemp -d) && git archive v0.8.9 server/src | tar x -C "$before"
      KALZIT_TEST_RELEASE_SOURCES="$before/server/src" cargo test --locked -p kalzit --lib \
        the_list_is_what_the_release_before_knows -- --ignored

  A form behind a value of any type (`Value`) is not seen: when such a form
  gets a type of its own that is not strict, add it to `ALSO_STORED`.
- `make.mjs` stores one record of each kind with fields and values that are not the defaults
  (`forms.mjs`). Both programs must answer it as it was sent; the one before must also take it again and
  run its queries, with rows from the SQLite source. So a new field also belongs into `forms.mjs`.

A query the release before cannot run is a known exception with the version that brought it (`since`
under `runs` in `forms.mjs`). That release must then refuse exactly this query and keep everything
else. Each exception is named in `docs/operations/updates.md`, "Returning to an earlier version", and in
the release notes. Known today: the values a Zabbix query reads (`values`, `trend`), from 0.9.0 on.

The error of a rule whose value was not read (`EvalError::Unread`, from 0.9.0 on) is only in the unit
test. No request makes a waiting message that stays: every running program sends it or gives it up
within the hour, so the program before would find one only when it is written into the database
between the two, on SQLite and on PostgreSQL, and only its own worker would tell what became of it.

## Adding a table

`make.mjs` fails when a table has no row. So a pull request that adds a table also adds its record,
or the unit test `every_table_has_a_record_for_the_next_upgrade_state` fails:

- through the API: a request in `seed` of `make.mjs`, for that version on (`since`), and the table in
  `FILLED_BY_API` of `rows.mjs`;
- as rows in `rows.mjs`, when it needs a second system (an identity provider, a plugin).

A stored state is never edited or made again.
