# Test audit before 0.8.9 (2026-12-22)

How fast, how reliable and how sharp Kalzit's tests are, and what to change before the last
complete check of 0.8.9 and after it. Audit only: no test, workflow or product code was changed
and nothing was run locally. Proposals never skip, retry, quarantine, loosen or lengthen anything.

## Summary

- **Speed.** A full run takes about two hours, a gate 45 to 71 minutes. Two things decide this:
  on Windows, compiling and linking the server's test binaries (76 of 123 minutes of the full
  run), and in the gate, the visual comparison, which waits behind the e2e tests in one job (41
  of 61 minutes). Moving or shrinking these two gives more than all other proposals together.
- **Reliability.** Few of the current reds are flaky: of the ten failures on main, nine are
  deterministic and were merged because the gate does not run those tests. The larger problem is
  signals nobody sees: the PostgreSQL nightly has been red 17 nights in a row, the performance
  budgets do not run whenever any other browser test fails, and the warehouse nightly is green
  without testing anything.
- **Finding power.** The page guards visit every route but almost only in English, as the owner,
  with data, and never compare a page with common sense: "1 organizations" or a wrong next run
  passes every test. 45 glitch findings (Linux) that are not on the known list sit
  unread in a report of the last full run; two of them are provoked by a test.
- **Before 0.8.9** eight small things are worth doing (list A). The most important: repair the
  PostgreSQL nightly, run the budgets regardless of other failures, and do the last complete run
  in German too, on the final commit, with the reports read.

| Severity | Speed (TP) | Reliability (TR) | Finding power (TF) |
|---|---|---|---|
| high | 2 | 3 | 3 |
| medium | 7 | 9 | 8 |
| low | 6 | 5 | 3 |

High = blocks the release check from being trusted, or decides the run time; medium = real cost or
real gap; low = tidy up.

## Sources and how to read the numbers

| Run | What | Duration | Result |
|---|---|---|---|
| 50907105889 | full, main at `1221e7dc0` ("M") | 123 min | failed (e2e only) |
| 50888495199 | full, `fix/kit-trace-graph-089` ("F") | 129 min | failed (e2e only) |
| 50902249427 | gate, `fix/texts-formats-089` ("G1") | 61 min | green |
| 50913936378 | gate, `fix/kit-trace-graph-089` ("G2") | 51 min | green |

Also read: the failed CI runs since 14 December, the nightly histories, the 128 lines of the
local `flaky.log`, the cache list, `docs/quality/ui/final-run-089.md`, the specs, `ci.yml` and the
nightlies. The local CI was not measured (it has shards and nextest; GitHub has neither).

**[measured]** comes from those logs. **[estimate]** is calculated from them, with how sure it is
(high, medium, low). **[read]** comes from reading code. Four runs are a small sample: Windows
compile times alone vary between 48 and 76 minutes. Effort: S = up to half a day, M = one or two
days, L = more.

## Where the time goes [measured, minutes]

| Part | M | F | G1 | G2 |
|---|---|---|---|---|
| Server tests Windows, whole job | 123 | 81 | 48 | 41 |
| - compile and link | 76 | 48 | 25 | 20 |
| - tests running | 41 | 28 | 19 | 18 |
| Server tests Linux, whole job | 34 | 31 | 17 | 21 |
| Browser tests step, Linux | 57 | 54 | 6 | 5 |
| Browser tests step, Windows | 58 | 51 | 5 | 6 |
| Visual comparison (in the Linux e2e job) | 40 | 38 | 41 | 34 |
| UI unit tests Linux, first run and New York run | 10 + 9 | 8 + 7 | 9 + 8 | 9 + 8 |
| UI unit tests Windows | 14 | 14 | 11 | 9 |

Browser tests per file (M, Linux, minutes of test time on two workers): glitch-rules 24.2,
focus-rings 12.9, a11y 11.2, layout-rules 7.9, layout 7.2, frames 6.7, i18n-routes 5.0, all others
together about 37.

Slowest server binaries (M, Windows, seconds): unit tests of the library 595 (2118 tests), sharing
147, settings_dashboards 139, api 120, alerting_routing 100, plugins 97, alerting_delivery 97.
Slowest UI test files (Linux / Windows, seconds): datasources 14 / 23, dashboards 15 / 22, features
13 / 21, viz 12 / 16, orgFailure 13 for only 9 tests. No single file dominates the UI tests; the
cost is spread over 413 files (only 38 to 42 % of the time is spent in tests, the rest is loading
modules and setting up jsdom).

## 1. Speed

| Id | Where | Sev. | Evidence | Proposed fix | Expected saving | Effort | Status |
|---|---|---|---|---|---|---|---|
| TP-1 | `ci.yml`, server tests on Windows (full) | high | The job is the end of the full run: 7,372 s in M, of which 76 min compile and link about 67 test binaries with full debug information. GitHub uses `CARGO_PROFILE_DEV_DEBUG` only in two nightlies; the local CI sets `line-tables-only` for everything. [measured] | First step: `CARGO_PROFILE_DEV_DEBUG: line-tables-only` for the server, data source and postgres jobs. Second: split the Windows binaries over two jobs, or join the integration files into a few binaries. File names and lines stay in backtraces. | First step 15 to 30 min on Windows [estimate, medium: a Linux build took 7.4 min in the nightly with it, 10.8 min in M without it, on different days]. With the split, the job ends near 60 min [estimate, medium] | S, then M | first step fixed (#820): building the gate's tests 31.6 to 9.5 min on Windows [measured, one run]; second step fixed: most of the time was the disk, not only the build. The tests' databases lay on the runner's slow disk C:; on D: the same tests of five programs took 522 s instead of 1,477 s [measured, one machine, run 52390703454]. The tests now use D: and are split over two jobs, unit tests and integration tests (`.github/scripts/server-tests.sh`) |
| TP-2 | `ci.yml`, "Visual comparison" in the Linux e2e job | high | 34 to 41 min, always after the browser tests; it makes this job the end of every gate (G1: 3,618 s, every other gate job at most 48 min). [measured] | An own job, split by width into two or three shards. The e2e binary comes from TP-3. All 850 screens stay. | Gate 61 to about 48 min in G1 [estimate, high]; the Linux e2e job of the full run 110 to about 70 min [estimate, high]. The full run gets shorter only together with TP-1. | M | fixed (#821): two jobs of 26 and 40 min without a cache, the second on a slow runner [measured] |
| TP-3 | `ci.yml`: e2e, msi, packages, docker | medium | The same `e2e` profile binary is built in several jobs: Linux e2e 425 to 509 s, Windows e2e 676 to 1,419 s, msi 1,162 s, packages 492 s, docker 808 s. [measured] | Build once per system in one job, hand it on as an artifact with the commit in its name; packages that need another target keep their build. | 20 to 35 runner minutes per full run [estimate, medium]; wall time only for jobs that wait for it | M | open |
| TP-4 | GitHub cache | medium | 100 caches, 11.2 GB against a 10 GB limit. The Windows e2e cache of main was evicted: two of four runs built without it (1,419 s against 676 and 712 s). The server caches of main are from 14 December. Docker layers and per-branch copies (330 MB of visual baselines, 660 MB of Rust) push them out. [measured] | Save Rust caches only on main, with a key that changes with `Cargo.lock` and is written by the full run; Docker layers into the registry or without cache; delete a branch's caches when it is merged; one baselines cache keyed by its lock file. | About 12 min on Windows e2e whenever it misses today [measured difference], half of the runs seen | S | fixed (#820); the effect shows after the first run on main |
| TP-5 | `ci.yml`, `datasources`, `datasources-more`, `sql-kv`, `ldap` | medium | Each compiles every test of the server to run one to three binaries: ldap 623 s for 8 s of tests, datasources-more 828 s for 9 s, sql-kv 834 s for 11 s, datasources 604 s for 55 s. The `acme` job builds only its own test: 182 to 244 s. [measured] | `cargo test --no-run --test <name>` (and `--lib` where needed) in each job. | About 35 runner minutes per full run [estimate, high]; no wall time | S | open |
| TP-6 | `ci.yml`, server tests | medium | `cargo test` runs 67 binaries one after the other: 41 min on Windows in M. The local CI uses nextest. [measured, read] | nextest on GitHub as in the local CI, with the same group for tests that need the machine alone. | 5 to 15 min on Windows full [estimate, low: tests already run in parallel inside a binary] | S | not built: on Windows the gate's 510 integration tests took 499 s with 4 threads and 466 s with 8 instead of 606 s, all passed, the unit tests 297 s instead of 280 s [measured, one machine each, run 52390703454]; with the split no job waits for it |
| TP-7 | `ui/e2e`: glitch-rules, focus-rings, frames, layout-rules, layout, a11y | medium | Six guards visit nearly the same 70 to 80 pages one after the other; together 70 of 112 min of test time (63 %). Each signs in, opens and waits again. [measured] | One visit per page and width that runs all measurements which change nothing; clicks and focus walks afterwards. Every rule keeps its own named step and its own known list. | 20 to 30 min of test time, 10 to 15 min of wall time [estimate, low until one page is measured] | L | open |
| TP-8 | `ui/e2e/i18n-routes.spec.ts` | medium | One test per language walks all pages: 150 s each; the German one is `@smoke` and takes 108 to 156 s, up to 45 % of the gate's browser step. It cannot be split over workers. [measured] | One test per page group, all `@smoke`. | 1 to 2 min per gate [estimate, medium] | S | open |
| TP-9 | `ci.yml`, UI checks: second run in `America/New_York` | low | All 9,433 tests run again for the clock change: 415 to 524 s on Linux in every gate. The whole job takes 17 to 20 min and ends long before the Windows server tests. [measured] | Keep the run whole. If the UI checks ever decide a gate's length, put it into a job of its own beside the first run. Not narrowed to some files, see list C. | None today; up to 9 min on the UI job if it ever counts [measured], for one more `npm ci` | S | open |
| TP-10 | `ui/e2e`, full run without shards | medium | Two workers, 57 min; the local CI uses two shards. [measured, read] | Two shards per system on GitHub, after TP-3 (the build would be paid twice otherwise). | About 25 min of the e2e job [estimate, medium] | M | open |
| TP-11 | `ui/e2e/reports-takeover.spec.ts` | low | One test, 78 to 108 s: it waits for the real scheduler. [measured] | Move the server's clock in the test server as `KALZIT_E2E_FIXTURE_NOW` does for the fixtures, or an e2e-only "run due reports now" call. | 1 to 1.5 min [estimate, high]; also removes a dependence on the real clock | M | open |
| TP-12 | `ui/e2e/support/guard-pages.ts`, `settle()` | low | Waits for a quiet network for up to 2 s at each measurement; a page that polls always pays the full time. [read] | Wait for the app's own signals (no pending query, fonts loaded, two equal frames). Same change as TR-7. | Unknown; count the calls that hit the limit first | M | open |
| TP-13 | UI tests with real waits | low | orgFailure 13 s for 9 tests; fixed waits of 400 to 800 ms in analyses, dashboards, settingsPage, apps, graphApp. [measured, read] | Fake timers. | Under 1 min [estimate, medium]; the gain is reliability | S | open |
| TP-14 | `ci.yml`, "free disk space" | low | 41 to 167 s per Linux job, also where the job uses little space. [measured] | Only in the jobs that need it (Docker, all server tests); print free space at the end of each job to decide. | Up to 2 min per job [estimate, medium] | S | open |
| TP-15 | CI runs of superseded pushes | low | About 20 of the last 38 runs on 21 December were cancelled, after 0 to 57 min. [measured] | Start a gate when a branch is ready and batch reviewed PRs (standing practice); no workflow change. | Runner time only | S | open |

What does **not** need work: the number of UI test files, single slow UI tests (only one or two are
over 3 s), lint and format steps (seconds).

## 2. Reliability

| Id | Where | Sev. | Evidence | Proposed fix | Effort | Status |
|---|---|---|---|---|---|---|
| TR-1 | `postgres-nightly.yml`, `server/tests/alerting_delivery.rs:1428, 2172` | high | Red 17 nights in a row (5 to 21 December; last green on the 4th). Since 9 December two tests fail every night (not on 5 to 8 December, when only those of TR-2 failed): `a_webhook_skips_the_certificate_check_only_when_told` and `a_jira_contact_point_skips_the_certificate_check_only_when_told` use `ORDER BY rowid`, which only SQLite has. [measured] The product code uses no `rowid`. [read] | `ORDER BY created_at, id` in both, and the same in `server/src/datasources/api_tests.rs:344, 4254`. | S | fixed (#757, 94bb714f8) |
| TR-2 | same file, line 573, and `people_without_source_rights_see_states_not_data` | high | `a_resolve_held_back_by_a_silence_is_sent_when_it_ends` fails on PostgreSQL on 14 of these 17 nights (not on 5, 11 and 19 December), and already on 1 and 2 December: the owed resolve is missing. The second one failed on 5, 9 and 16 December. Neither fails on SQLite. This can be a real fault for installations on PostgreSQL: a "resolved" message that is never sent. [measured; cause not known] | Diagnose before the release, starting with the order of the two transactions (silence ends, resolve is owed). Fix the product or the test, whichever is wrong. | S to M | fixed (#757, 94bb714f8): a product fault, evaluations were lost on PostgreSQL |
| TR-3 | `ui/e2e/playwright.config.ts:98-103` | high | The `budget` project depends on `chromium`. One failed browser test switches off typing, dragging and the three charts with 100,000 points: these are the "3 did not run" in every failed full run. Main's last full runs failed, so 0.8.9 currently has no measured budgets. The local CI already runs them apart. [measured, read] | In `ci.yml` a second step after the browser tests, also after a failure: `--project setup --project budget --no-deps`, and the first step without `budget`. They still run last and alone. | S | fixed (#766, 24734c95f) |
| TR-4 | `ci.yml`, full `cargo test --locked` | medium | No `--no-fail-fast` (the gate and the nightly have it): the first failed binary hides all later ones, so a second run is needed to see the rest. Same for the steps of the postgres and data source jobs. [read] | Add it to the full run; later steps of those jobs run also after a failure. | S | fixed (#766, 24734c95f) |
| TR-5 | `warehouses-nightly.yml` | medium | Green every night, but there are no credentials and every test step is skipped. [measured] | Name the run "nothing tested" in its summary and end neutral, or stop the schedule until credentials exist. Recorded answers stay covered by the normal tests. | S | open |
| TR-6 | `ci.yml`, `postgres` job of the full run | medium | Leaves out ten files that can run on PostgreSQL: alerting, alerting_delivery, alerting_routing, datasource_purge, explorations, network_profiles, provisioning, reports, sharing, usage, and the library tests. They run on PostgreSQL only in the red nightly. Without a database address such tests return early and count as passed. [read] | The full run uses the nightly's list. A test without a database prints "not run", and a job that promises PostgreSQL fails when the address is missing. | S | fixed (#766, 24734c95f) |
| TR-7 | `ui/e2e/layout-rules.spec.ts:114-127`, `frames.spec.ts:52-62`, `glitch-rules.spec.ts:153, 221` | medium | "The page did not hold still" on Windows (phone, dashboards, 21 December): each guard has its own loop that measures up to 10 or 20 times and does not say what moved. [measured, read] | One shared helper that names the element that still moves, then fix that cause (likely late data or a polling list). No more attempts. | S to M | open |
| TR-8 | `useElementSize`, charts and tooltips | medium | "ResizeObserver loop" ended tests on 30 November (panel-editor-link), 18 December (glitch-rules "new panel") and 21 December (edit-mode "three panels across", Linux only). The root is one: layout is changed inside the observer. RO-1 is still open. [measured] | #755 repairs the tooltip. Finish RO-1 for all users of the hook: measure in the observer, change in the next frame. A product fix, not a filter for the message. | M | fixed (#918) |
| TR-9 | Time limits in server tests | medium | 63 places compare with real time (cluster 5 and 10 s, `sharing.rs:1627` under 1 s, `datasources/mod.rs:3676` under 2 s, `jira/api.rs:877` under 1 s); sleeps of 100 to 500 ms nine times in `plugins.rs`. This group produced most server entries in `flaky.log`. [read, measured] | Wait for an event or use the injected clock (`state.clock`). Where a time is the subject, compare two measurements of the same run. Begin with files in `flaky.log`. | M | open |
| TR-10 | Time budgets inside UI unit tests | medium | `analysis.test.ts`, `documents/budget`, `dashboards.test.tsx:1392`, `fieldConfig:350`, `graph/budget`: real time while other workers load the machine. The 20-panel budget failed three times (12 and 13 December). [read, measured] | Move them to the budget project, which runs alone and calibrates the processor; or count the work (renders, calls) instead of milliseconds. Same limits. | M | open |
| TR-11 | `ui/e2e`: 24 fixed waits, 269 "is not there" checks | medium | `waitForTimeout` in about (3), budget (3), graph (3), context-menus (2), glitch-rules (2), shell (2), and once each in edit-from-view, flows, frames, layout-rules, row-menus, signin-picture, stale-chunk, traces-settings-apps and `visual/setup.visual.ts`. Those in frames, glitch-rules, layout-rules and the visual setup are 100 ms steps of a loop that measures again (see TR-7). A check that something is absent passes when the page has not loaded yet. [read; how many of the 269 are affected is not known] | Wait for a named state. A guard test refuses new fixed waits and asks that an absence check follows a check for something present. | M | open |
| TR-12 | Page guards against real servers | medium | Tests in a file share one server and its data; two of three known order problems came from there (PG-4). [read] | PG-4 as planned for after 0.8.9; run the files in changed order once a week to see what is left. | M | open |
| TR-13 | `flaky.log`, log reading | low | At least ten entries say "no test named in its log" (24 and 26 November, 7, 10, 12, 13, 14, 20 December): cause lost. [measured] | Read the JSON reports of Playwright, Vitest and nextest instead of text; keep the log when a job died. | S | open |
| TR-14 | `ci.yml`, artifacts | low | Browser output is uploaded only after a failure (FR-80). | In #753; nothing further. | - | fixed (#753, 7ac48fcc0) |
| TR-15 | GitHub itself | low | 18 December: one run lost 12 jobs because the checkout could not reach GitHub. 21 December: a Windows runner lost its connection after 76 min of server tests. 14 to 17 December: the data source jobs were shut down four times (fixed: databases start after the build). [measured] | The long link phase is the likely load behind the lost runner; TP-1 lowers it [estimate, low]. Checkout failures are outside the change and may be rerun once under the standing rule. | - | open |
| TR-16 | Ignored server tests | low | Four Jira measurements run nowhere; three warehouse tests never in effect. [read] | Run the Jira ones in the benchmark nightly; warehouses see TR-5. | S | open |
| TR-17 | `every_declared_route_enforces_its_access`, `server/tests/api.rs:636` | low | Ends with "more than 0 checked"; if routes vanished from the list it would still pass. [read] | Compare with the number of declared routes that are not public. | S | open |

### The failures on main (run M) and why the gate let them through

| Failure | Kind | Fixed in | What would have caught it before the merge |
|---|---|---|---|
| layout, share dialog at 360 px, English and German | real, always | #755 | layout spec for changed areas in the gate (TF-1) |
| layout, reports row in German wraps | real, always | #755 | same |
| frames, report at 360 px: remove button outside | real, always | #755 | frames spec, same |
| frames "alert history" at 360 px: known entry no longer needed | list out of date, always, both systems | #752, #753 | same |
| glitch-rules "help: installation" at 360 px: known entry no longer needed | always, **Linux only**: the table fits there but is still 387 px wide on Windows | #755 | same; see the note below |
| ui-kit-086, two tests for tabs on a phone | test out of date, always | #755 | specs that use the changed kit part, same |
| graph-held, reading card and "Abbrechen" | test holds a request open, always | #755 | same; cleaning up routes in the page fixture |
| edit-mode, three panels across | intermittent, product | #755 | TR-8 |

"help: installation" shows why a known entry may go only when the glitch is gone on both systems:
#752 first removed the entry alone, and its next full run (50907284790) failed on Windows with
"new: help: installation @360 table-sideways, 387 px wide in a 360 px frame"; it then put the entry
back. #755 repairs the page (a wide table in a step scrolls in its own box) and removes the entry;
its full run has to show this on Windows and Linux. [measured, read]

### Every flaky.log group with its likely cause

| When | Entry | Likely cause | State |
|---|---|---|---|
| 24 Nov | neo4j `a_refused_connection…`, `communities_project_stream_and_drop` | time limits under load | TR-9 |
| 24 Nov | UI settings075 CORS and backups; Linux UI without a name | 5 s limit under load; no name kept | #499, TR-13 |
| 26 Nov | batch 444, jobs died | runner or machine | TR-13 |
| 27 Nov | a11y panel editor, graph-style 144 and 205, layout 900 px, graph 745 | real, both systems | fixed then |
| 27 Nov | dashboards "Edit query" in the empty graph state | wait too short under load | #499 |
| 30 Nov | visual, reports | real clock, Monday 07:00 | fixed in #459 |
| 30 Nov, 18 and 21 Dec | ResizeObserver loop | layout changed inside the observer | TR-8 |
| 1 Dec | OpenSearch cache locked; exit 143 in data sources | process left over; memory during the build | fixed (databases start later) |
| 1 Dec | visual, backup target form | scroll position while the page grew | fixed (page loads first) |
| 1 to 8 Dec | UI toolbar, provisioning, backButton, live, variableKinds, features, history, shortPanel | first load of the app inside a test's 5 s | #499 |
| 1 to 8 Dec | graphApp, sigmaCanvas (10 s import), styleUi | large module loaded inside a hook | VCI-1, open |
| 2 and 4 Dec | `gh-run.sh` finds no run; PR head is old | GitHub answers late | tooling, watch |
| 4 and 6 Dec | live tests `limits_close…`, `many_feeds…`, `shutdown_lets_a_running_feed…` | ratio of two real times | partly fixed, TR-9 |
| 6 Dec | sidebarMotion "clears the attribute" | end of an animation in real time | open, TP-13 |
| 6 Dec | a11y organizations, panel-errors 175, rights-people 8, i18n glossary, devgen | real, both systems | fixed then |
| 6 and 14 Dec | budget, typing | other load on the machine | runs alone since; TR-3 |
| 7 to 14 Dec | visual, several without a name | not known | TR-13 |
| 9 Dec | panel-menu 69, regional-format 54, ui-kit-086 97, docker | batch problems; cause not kept | TR-13 |
| 10 Dec | export `excel_exports_have_no_cell_limit…` | shared temporary files, passed later | open: own folder per test |
| 12 and 13 Dec | network_profiles certificate, editor-csp 15, graph-style 235, graph-tigergraph 152, i18n-routes, layout shares | mostly real changes in the batch | fixed then |
| 12 and 13 Dec | 20-panel budget, shortcuts help, two data source tests | real time under full load | TR-10 |
| 12 and 13 Dec | ai `a_dropped_call_is_still_counted…` | fixed 300 ms wait | fixed |
| 14 Dec | Windows part died; Windows server without a name | machine | TR-13 |
| 14 Dec | a11y provisioning and instances, editor-csp 225 | real | fixed then |
| 17 Dec | org-logo 121 | request handler still running at the end | fixed in the page fixture |
| 19 Dec | GitHub 503 blocks a tree in `merge.sh` | an outside error stored as a verdict | open: store only test results |
| 20 Dec | Linux e2e without a name | not known | TR-13 |
| 21 Dec | #747 runner lost | infrastructure | TR-15 |
| 21 Dec | #748 visual over 40 min | the step had grown to its limit; limit raised in #749 | TP-2 removes the cause |
| 21 Dec | #751 "hold still" | not known | TR-7 |

## 3. Finding power

### What the page guards cover today

| | Widths | Language | Themes | Role | State of the page |
|---|---|---|---|---|---|
| glitch-rules | 360 to 2560 | English | light, dark | owner | with data, some opened menus |
| frames | 360 to 2560 | English | light | owner | with data |
| focus-rings | 1280, 1500 | English | light | owner | with data |
| layout-rules | 360 to 2560 | English | light, dark | owner | with data |
| layout | 360 to 1920 | both at 360, single tests in German | light | owner | with data |
| a11y | 1280, some at 360 and 900 | English in light, German in dark | light, dark, contrast | owner | with data |
| visual, 850 screens | 360, 390, 1280, 2560, 3440 | English | light, dark | owner | with data, some empty |
| `e2e:sweep`, not in any workflow | 390, 1024, 1440 | both | light, dark | owner | with data |

All routes but one (`/anmelden/sso-test`) are visited, and a guard test keeps the list complete.

| Id | Where | Sev. | Evidence | Proposed fix | Effort | Status |
|---|---|---|---|---|---|---|
| TF-1 | Gate, choice of browser tests | high | 105 `@smoke` tests, of the page guards only 4 to 5 pages. Nine of ten failures on main were always reproducible and merged through a green gate. [measured] | Run the guards for the pages a change touches: map each feature folder to its pages, and all pages when the kit, tokens or shared styles change (in shards, after TP-2). Start with frames, layout and the known lists at 360 px. | M | open |
| TF-2 | All geometry guards | high | English only, except parts of `layout`. German labels are up to 51 % longer (FR-97), and most people here use German. [read] | Now: the last run also in German at 360 and 1280 px (list A). Later: German for every guard in the full run; English and German take turns by page in the gate. | S now, M later | open |
| TF-3 | `ui/e2e/.output/glitches.md`; only `chunk-load-failed` fails a run | high | M on Linux: 303 findings in 209 of 1,625 tests, 68 different, **45 not on the known list** (Windows 48). By kind: 21 layout shifts, 12 long frames, 3 lost focus, 4 scroll jumps, 1 error message, 4 requests sent twice (three on both systems; the fourth is dashboard views on Linux, a panel's view state on Windows). Two of the 45 are made by a test and are no fault: `toast.spec.ts` answers the save of the profile page with a 500 on purpose, which gives the error message and the doubled `PATCH /me/preferences`. Nobody reads the report. [measured, read] | Now: read and sort the 45 and 48 (list A); findings a test makes on purpose go on the known list with that reason, as `docs/quality/ui/sentinels.md` does for `updates.spec.ts`. Later: fail on a **new** key, as the other known lists do; long frames stay a report because they depend on the machine. | S now, M later | open |
| TF-4 | `ui/e2e/glitch-rules.spec.ts:565-574` | medium | A named state counts as tested when it opened at one width; an error at the others is swallowed (only a note in the report). At most 6 menus per page are opened (`MAX_TRIGGERS`), further ones are dropped silently, and only at 360 and 1280 px; a dialog that does not show in 5 s is passed over. [read] | Each state declares its widths and must open there; report dropped triggers and dialogs that did not open, then raise the number for the last run. | S | open |
| TF-5 | Whole UI | medium | No guard opens a page as viewer, editor or organization admin; roles appear in about six specs. Wrong buttons and empty frames for people with fewer rights stay unseen. [read] | The page list with an expected result per role (allowed, refused, hidden in the menu), checked with frames and console. Viewer and editor first. | M | open |
| TF-6 | Whole UI | medium | No page is checked while loading, empty, refused (403) or failing (500); answers are faked in about seven specs. [read] | One spec over all routes: first requests held, then empty, then 403, then 500. Rules: a heading, a plain message, a way on, no console error, no layout shift above the limit when data arrives (P4). | M | open |
| TF-7 | Server, organization routes | medium | The generic test covers strangers and people without a session, not a member whose role is too weak. That is covered only by hand-written tests; no list shows gaps. [read] | A second generic pass: for each `Access::Org(permission)` route a member without that permission gets 403. Rules checked in the handler get a short table (API-2 of the 0.8.8 plan). | M | open |
| TF-9 | Texts on the page | medium | About 25 of the 97 findings are words and numbers. No test reads the rendered text. [read] | Text rules in i18n-routes, both languages: 1 with a plural, raw keys (`maxWindowMs`), a heading in lower case, two spaces, the same sentence twice, two time formats on one page, "on" before a bare time. Report only for the first run, then a known list. | S to M | open |
| TF-10 | Values on the page | medium | FR-14, 43, 45, 64, 65: the page contradicts itself (next run, "0 installed", "No data" over a line). [read] | A few checks of meaning: header, list and schedule name the same next run; a count equals its rows; a panel with a series has no "No data" chip; a page's entry is current in its menu. | M | open |
| TF-11 | `ui/e2e/visual` | medium | A picture test finds changes only. The 97 findings were all in approved pictures. The approval of a new picture asks for nobody's look. [read] | Changed baselines appear in the PR side by side, and the review names each screen it looked at. The last run looks at all (below). | S | open |
| TF-12 | Phone rules | medium | 55 known entries on phones (30 small touch targets, 22 very small, 3 tables), 97 cut focus rings. A rule with a long list finds new faults, but the old ones stay. [measured] | Reduce per release with a target number; the 22 very small targets first. | M | open |
| TF-13 | Firefox and WebKit | low | Only `editor-csp` (5 to 6 tests). [read] | The smoke tests in both on the weekly run (P12). | M | open |
| TF-14 | Four further themes | low | Papier, Kalzit, Graphit and Nacht only in the kit gallery at 1280 px. FR-11 and FR-86 are of this kind. [read] | Contrast check on all pages in all themes, weekly. | S | open |
| TF-15 | Security rules in `CLAUDE.md` | low | Tests found for: metadata addresses, own database, public links (rights, neutral answer, D1), snapshots, CORS, registration limits, encrypted backups, AI opt-in, redaction and limits, report recipients, managed resources, the TigerGraph install access. Searched by name, not every rule traced: the order of AI limits and the retention periods were not confirmed. [read] | A table "rule, test" in the security notes with a guard that each named test exists. | S | open |

TF-8 is withdrawn: a search over about 480 routes found 17 without an obvious server test. Of those,
the ones looked up (sessions, annotations, analysis versions, team group links, updates, held graph
export) are tested; a path search does not show whether every refusal is covered (TF-7 would).

### The 97 findings: which rule would have found them

Assigned by reading each row; some fit two classes and are named once.

| Class | Findings | Rule that finds it | In the gate? |
|---|---|---|---|
| Content too wide, action far away, field too long | FR-1 to 5, 49, 53, 54, 66, 76 | column limit per page type at 2560 and 3440; distance between a form and its action | yes for changed pages |
| Overflow, cut or overlapping on a phone | FR-16 to 22, 25, 27, 30, 31, 33 | exists since #712 and #751 (frames, phone rules), but only for 4 to 5 pages in the gate | yes, TF-1 |
| Cut text at any width | FR-12, 50, 51, 55, 57, 62, 63, 69, 72 | scroll width larger than width without an ellipsis, also placeholders and selects | yes |
| Words and rows break badly | FR-15, 24, 28, 29, 34, 35, 42, 52, 60, 68, 97 | break inside a word; one item alone on the last line; German too | full run |
| Words, plurals, formats, repeats | FR-7 to 10, 13, 37, 38, 40, 46, 47, 56, 67, 70, 71, 73, 78, 96 | text rules (TF-9) | yes, cheap |
| The page contradicts itself or lacks data | FR-14, 26, 43 to 45, 48, 61, 64, 65, 77 | checks of meaning (TF-10); a state must open (TF-4); charts have ticks | a few in the gate |
| Layout shift, focus, long frames, double requests | FR-79, 88 to 95 | sentinels with a known list (TF-3) | yes, except long frames |
| Uneven rows, sizes, alignment | FR-6, 23, 32, 58, 74, 75, 82 to 85 | relation rules: same left edge, same height, near the trigger | full run |
| Look and taste | FR-11, 36, 39, 41, 59, 81, 86, 87 | no rule; a person looks at the pictures | no |
| Tooling | FR-80 | - | #753 |

### How to do the last complete run of 0.8.9

The run of 21 December looked at three widths, one theme each and only English. To miss as little
as possible:

1. **Freeze first.** Merge #752, #753, #754 and #755 and list A, then no further UI change. All
   steps use this one commit; a fix afterwards repeats steps 2 and 3.
2. **Full suite** on that commit, with the budgets run (TR-3) and "did not run" at zero. Start
   `postgres-nightly` and `tigergraph-nightly` by hand on the same commit.
3. **Sweep on GitHub** (A-5): all pages in German and English, light and dark, phone, tablet and
   desktop, plus the glitch rules with all menus opened. Pictures and reports are kept as an
   artifact.
4. **Read the reports**: every sentinel key that is not known, on both systems; every state that
   did not open; every route that was not reached. Each gets "fixed", "known, because" or a
   finding.
5. **Look at the pictures**, by area and not by width: 360, 1280 and 3440 px, light and dark, the
   German ones beside the English. Two people or passes with different questions: one for space
   (cut, overlap, alignment), one for meaning (do words, numbers and states agree?). The meaning
   pass finds what no rule finds today.
6. **Walk as other people**: sign in once as viewer and once as editor through the main menu, once
   with an organization without any data, once with a data source that is switched off.
7. **Compare with the 97**: for each finding marked fixed, look at the new picture.

## List A: before 0.8.9

Small, low risk; each finds more in the last check or removes a false signal. "Meets" names
PRs that touch the same files and were open on 21 December; all of them are merged now.

| No. | What | Findings | Files | Meets | Effort |
|---|---|---|---|---|---|
| A-1 | Repair the two `rowid` tests; find out why the owed resolve and the rights test fail on PostgreSQL; a green nightly before the tag | TR-1, TR-2 | `server/tests/alerting_delivery.rs`, `server/src/datasources/api_tests.rs`; maybe `server/src/alerting/` | none known | S to M |
| A-2 | Budgets run after a failure too | TR-3 | `.github/workflows/ci.yml` (e2e job) | #753 | S |
| A-3 | `--no-fail-fast` in the full server tests; later steps run after a failure | TR-4 | `.github/workflows/ci.yml` (server, postgres, data sources) | #753 | S |
| A-4 | The PostgreSQL job of the full run covers all files that can run on it (after A-1) | TR-6 | `.github/workflows/ci.yml` (postgres job) | #753 | S |
| A-5 | Manual workflow for the last run: `e2e:sweep` and the glitch rules in both languages, artifact kept | TF-2, how-to step 3 | new `.github/workflows/ui-sweep.yml`; `ui/e2e/support/guard-pages.ts` (language from the environment) | #754 (`sweep/pages.ts`) only if pages change | S |
| A-6 | States must open at their widths; dropped menus are reported | TF-4 | `ui/e2e/glitch-rules.spec.ts`, `ui/e2e/support/glitch-states.ts` | none known | S |
| A-7 | Sort the new sentinel findings (45 Linux, 48 Windows), first the 3 double requests that no test provokes (alert route check, opens of an analysis, dashboard views or a panel's view state); the server error on the profile page is provoked by `toast.spec.ts` and only needs its known entry | TF-3 | reading only; fixes as findings | #753 fixes some (FR-88 to 95) | S |
| A-8 | Text rules over all pages in both languages, report only | TF-9 | `ui/e2e/i18n-routes.spec.ts`, new helper in `ui/e2e/support/` | #754 fixes the texts; run after it | S to M |

A-2, A-3 and A-4 belong in one PR after #753. A-1 is independent and comes first. If time is short:
A-1, A-2, A-5 and A-7.

## List B: after 0.8.9, in this order

1. TP-1 first step (debug information), TP-4 (cache), TP-5 (build only what runs): small, large
   effect.
2. TP-2 with TP-3 (visual job apart, one binary), then TF-1 (guards for changed pages) with the
   time gained.
3. TF-3 (new glitches fail), TF-2 (German everywhere), TF-7 (weak roles).
4. TF-5 and TF-6 (roles; loading, empty, refused, failing), TF-10 (meaning), TF-11.
5. TR-7 to TR-12 (causes of flaky tests), TR-13, TR-5.
6. TP-6, TP-8 to TP-10, TP-1 second step, then TP-7.
7. The rest: TP-11 to TP-15, TR-15 to TR-17, TF-12 to TF-15.

## List C: rejected

| Idea | Reason |
|---|---|
| Retry failed tests, quarantine, longer limits, a looser picture comparison | Standing rule; they hide the cause. |
| Drop Windows from the gate | Both systems are first class, and Windows-only failures exist (TR-7). |
| Compare fewer than 850 screens in the gate | They are the only guard for unintended changes over all pages. The time problem is the place in the job (TP-2). |
| All browser tests in every gate | About 57 min per system for each PR; TF-1 finds the same classes for less. |
| Use all processors for the UI tests | The timeouts of 1 to 8 December came from load. |
| Drop the New York run, or run it only for files that name dates or time zones | It is the only check of clock changes. A test that shows a component which formats a date somewhere below names neither `Date` nor `Intl` itself, so such a list would let faults through the gate. |
| Turn off layout-shift findings that come from slow machines | A shift is a fault of the page whatever the speed; only long frames depend on the machine. |
| Filter the ResizeObserver message in the console guard | It is a real extra layout pass (TR-8). |
| A hosted service for pictures or component stories | Costs, data leaves the house, and the kit gallery exists. |
| Replace jsdom by a real browser for all UI tests | 413 files; the gain is in layout, which e2e already covers. P5 stays an option for single parts. |

## Not checked

- Whether the text rules (TF-9) give many false alarms; the first run is therefore a report.
- The real saving of TP-1, TP-6 and TP-7; each needs one trial run on GitHub.
- The local CI's own times and shards.
- Which refusals each single endpoint test covers (TF-7 would show it).
