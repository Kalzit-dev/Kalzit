# Quality sweep 0.8.8: how we test everything

Owner decision 13 Dec: 0.8.8 is a bug-finding and fixing release. What is merged stays (graph
alert measures, Jira paging and request gate, glossary, raw-control guard, process gaps). Settings
2 (#618, one frame for Konto and Verwaltung, new addresses with redirects) and the UI kit work
(#612, #622, #623, the kit branches per area, the CSS layers of board 577) are also in 0.8.8. Only
#616 (AI for graphs) moves to 0.8.9.

The goal is "a way to test everything": overlapping UI, visual bugs, performance, database and
API faults found automatically, then fixed, and kept from coming back. This plan lists what we
have, the detectors we add, the order, and the decisions the owner makes.

Principles for every detector below:

- **Deterministic verdicts.** A detector either fails a check or reports; it never retries into
  green. Thresholds are fixed and far from healthy values (as `THRESHOLDS` in
  `ui/e2e/support/glitches.ts`); timings are judged against a calibrated machine factor (as
  `budget.spec.ts` does) or as ratios, never as raw wall time on a busy machine.
- **Ratchet, not wall.** A new detector starts with a known-list of what main shows today
  (`*.known.json`, as `ui/e2e/layout-rules.known.json`). Unknown findings fail; a listed finding
  that is gone fails too ("fixed, remove it"). The list only shrinks; an entry needs a reason or a
  finding id.
- **Clean-room and offline.** Our own code on Playwright, the Rust test harness and tools we
  already ship. The one vendored rule engine (axe-core, already a dev dependency through
  `@axe-core/playwright`) stays; no SaaS, no network at test time, no Grafana code.
- **One place per finding.** Findings go to `docs/quality/sweep-088/<area>.md` (format in
  section 3), fixes go in small PRs that each add or tighten a check.

## 1. Inventory: what we test today

### 1.1 Server (Rust)

| Area | What runs | Where | Stage |
|---|---|---|---|
| Unit tests | in-module `#[cfg(test)]` across `server/src` (db, authz, alerting eval and state, shapes, parsers) | `server/src/**` | gate |
| Property tests | `proptest` on hand-written parsers (alert reduce, alert state, Bolt) | `server/src/alerting/eval/reduce.rs`, `server/src/alerting/eval/state/tests.rs`, `server/src/datasources/bolt.rs` | gate |
| Integration | 51 test binaries against a real server in process: API, access, sharing, alerting, reports, provisioning, SSO/SAML/SCIM, 2FA, plugins, cluster, backups | `server/tests/*.rs`, `server/tests/common/mod.rs` | core flows in the gate, all in full |
| PostgreSQL as own DB | 16 integration binaries again on `postgres:17` (api, access, cluster, db_copy, access_backups, ...) | `tools/local-ci/linux.sh` `postgres()` | full |
| Data source containers | PostgreSQL, MySQL, MariaDB, SQL Server, Prometheus, Elasticsearch, OpenSearch, Graphite, Redis, Oracle, ClickHouse, ArangoDB, Gremlin, Couchbase; warehouses against recorded answers | `linux.sh` `datasources*()`, `server/tests/warehouses.rs`, `server/tests/support/warehouse_mock.rs` | full (Linux) |
| Schema guard | a database from a newer Kalzit is refused in words | `server/src/db.rs` `refuse_newer_schema` and its test | gate |
| Migrations | 70 SQL migrations (numbered up to 0071) applied on fresh databases in every test | `server/migrations/` | gate |
| `kalzit db copy` | SQLite to PostgreSQL copy, refusals | `server/tests/db_copy.rs` | full |
| Backups | archive, restore, S3 | `server/src/backups/`, `server/tests/access_backups.rs` | full |
| Cluster | leader election, leader-only workers | `server/tests/cluster.rs` | full |
| Rights | rights audit of 3 Dec, server-owner rules, `server_admin_reach.rs` | `docs/quality/rights/audit-2026-12-03.md`, `server/tests/access.rs` | full |
| Security audit | `cargo audit`, `npm audit` | `linux.sh` `audit()` | gate when lockfiles change, full |
| Benchmarks | criterion graph benchmarks (build, JSON, algorithms, summary) held to `tools/bench/baseline.json` (+20 %) | `server/benches/graph/`, `tools/bench/`, `tools/local-ci/bench.sh` | on demand (`--bench`) |
| Slow statements | sqlx logs statements over `SLOW_STATEMENT` at warn | `server/src/db.rs` | runtime only, nothing reads it in CI |
| Metrics | `GET /metrics` (in flight, request counters) | `server/src/metrics.rs` | runtime only |
| Windows | the whole gate on Windows; MSI install and service with `--msi` | `tools/local-ci/windows.sh` `msi()` | gate (no MSI), MSI on demand |

### 1.2 UI (React)

| Area | What runs | Where | Stage |
|---|---|---|---|
| Unit and component | Vitest, about 8,900 tests in 374 files, React Testing Library | `ui/src/**/*.test.tsx` | gate |
| Lint, types, i18n | Biome, `tsc`, translation split check, glossary terms, raw-control guard (#611) | `ui/scripts/`, `ui/package.json` | gate |
| Bundle budget | start and total size budgets | `npm run budget` | gate |
| e2e | 95 Playwright specs, Chromium, Firefox and WebKit for engine checks | `ui/e2e/*.spec.ts`, `ui/e2e/playwright.config.ts` | `@smoke` (102 tests on 2026-12-21) in the gate, all in full |
| Glitch sentinels | layout shift, long frame, focus lost, scroll jump, error toast, duplicate request, on every e2e test, report-only with `KNOWN_GLITCHES` | `ui/e2e/support/glitches.ts`, `glitch-policy.ts`, `docs/quality/ui/sentinels.md` | every e2e run |
| Layout relations | header actions wrapped, row height and overlap, one-line wraps, popup outside viewport or away from trigger; 62 pages x 360/768/1280/2560 x light/dark | `ui/e2e/layout-rules.spec.ts`, `support/layout-rules.ts`, `layout-rules.known.json` | 5 pages in the gate, rest full |
| Accessibility | axe (WCAG 2.0-2.2 A/AA, best practice), serious and critical fail; main pages in light/en and dark/de | `ui/e2e/a11y.spec.ts`, `support/axe.ts` | full |
| Forced colors | Windows high contrast | `ui/e2e/forced-colors.spec.ts` | full |
| Panel clipping, scrollbars, tooltips, time picker viewport | targeted layout specs | `panel-clipping.spec.ts`, `scrollbars.spec.ts`, `tooltips.spec.ts`, `time-picker-viewport.spec.ts` | full |
| Visual comparison | every screen light/dark at 360/1280/2560, pixel diff against baselines in `Kalzit-dev/kalzit-visual` (moved from MouseWerk on 13 Dec; the old URLs redirect) | `ui/e2e/visual.config.ts`, `ui/e2e/visual/`, `docs/quality/visual/masks.md` | gate when UI changed (Linux), full |
| UI sweep | every page x light/dark x en/de x 1440/1024/390 with overflow, clipped text, truncated, overlap, target size, row height, contrast, name, focus, state frame, console; report-only | `ui/e2e/sweep/ui.sweep.ts`, `support/audit.ts`, `sweep/allow.ts` | on demand |
| Route coverage | every route of the router is in the sweep or in `UNVISITED_ROUTES` | `ui/e2e/support/routes.ts`, `sweep/pages.ts` | on demand (sweep) |
| Editing budgets | typing p95, longest task, drag without long tasks, calibrated against the machine | `ui/e2e/budget.spec.ts` | full |
| Graph and map benchmarks | first draw, settled layout, force iteration at 5k/20k | `ui/e2e/bench/graph.bench.ts`, `map.bench.ts` | on demand (`--bench`) |
| External test kit | `ui-testkit` (horizontal scroll, overlap, truncation, fixed bar, overlay, touch target, hover, focus walk, scroll, transitions, CLS, motion, theme, axe, console) at 360-1920 x light/dark | a local checkout of the kit (outside the repository), reports `docs/quality/ui/ui-testkit-2026-11-30.md`, `...-interactions-2026-12-01.md` | on demand, report first |
| Ultrawide | audits at large widths | `docs/quality/ultrawide/` | manual audit |

### 1.3 Gaps

| Id | Gap |
|---|---|
| G1 | The sweep and the test kit report but never fail; nothing keeps a fixed UI bug from coming back except the targeted specs. |
| G2 | Themes: the e2e checks know light and dark only; paper, calcite, graphite, night and contrast (`ui/src/theme/theme.ts`) are untested outside the kit gallery. |
| G3 | Widths: no check at 3440; the sweep uses 390/1024/1440, layout rules 360/768/1280/2560, visual 360/1280/2560. |
| G4 | States: pages are checked loaded and full. Empty, loading, error, long texts, many items, edit mode, side sheet open and every dialog, menu and popover open are covered only where a spec happens to go. |
| G5 | Stacking: overlap is measured on boxes; nothing asks `elementFromPoint` whether a control is actually reachable (the test kit does, report-only). |
| G6 | No interaction exploration: no crawler clicks every control or walks every keyboard path. |
| G7 | Frontend performance per route: only editing budgets and graph benchmarks; no load/interaction timings per route, no memory growth check, no 100k-node frame times. |
| G8 | Server performance: no latency under concurrent load, no query count per request (N+1), the slow-statement log is not read, no EXPLAIN or index check, no startup time budget. |
| G9 | Database upgrades: migrations only run on fresh databases. No database from 0.6.0 .. 0.8.7 is ever upgraded in CI; no integrity check after upgrade; no large volumes. Upgrades settled for 0.9.0 by `server/tests/upgrades.rs` (states of eight releases, SQLite and PostgreSQL, integrity check); an upgrade of a large database is still not tested. |
| G10 | Concurrency: SQLITE_BUSY, PostgreSQL deadlocks and leader handover are tested on single cases, not under load. |
| G11 | Backup/restore and `db copy` are not round-tripped with a full, large, upgraded database. Settled for 0.9.0 by `server/tests/round_trips.rs`. |
| G12 | API: no inventory of every endpoint, no fuzzing, no full authorization matrix (endpoint x role x org x public link), no check that errors never leak internals. |
| G13 | Soak: nothing runs for hours; leaks of memory, file handles, connections or database growth go unseen. |
| G14 | Windows: paths with spaces, DPAPI key, service restart and offline mode are covered by the MSI test on demand and manual checklists only. |

## 2. Detectors to add

Stages: **gate** = fast gate before merge (about 30 min budget, must not grow by more than 5
min in total); **full** = full suite on main (`main-watch.sh`) and the release gate; **nightly**
= a scheduled run on main outside active hours (decision D2); **on demand** = by hand, before a
release, or for a PR that touches the area.

How a finding fails: every detector writes findings with a stable key (route pattern, variant,
check, element as `parent > tag.class`, as the sweep already does). The verdict compares keys
with the detector's known-list: a new key fails, a vanished key fails. Measured values never
enter the key, so the verdict does not move with the machine.

### 2.1 UI crawler (D-UI)

One crawler replaces the report-only sweep as the place where every screen is checked. It builds
on `ui/e2e/sweep/` (pages, seed, settle, report) and `support/audit.ts` (checks), and folds in the
detector ideas of the test kit as our own code in `ui/e2e/support/` (both are ours; the kit stays
a separate tool for the website).

**Routes.** Every route of `support/routes.ts`, which reads the router itself, so a new route
without a crawler entry fails (as today). This includes the new settings addresses of #618
(`/admin/org/<section>`, `/admin/server/<section>`, `/account/<section>`, `/admin` with the
last-used section) and every entry of the redirect table `ui/src/features/settings/legacy.ts` (arrives with #618):
each earlier `/settings/...` and `/admin/...` address is visited and must land on its new address
with search and hash kept, with replace (no extra history entry). Detail routes get seeded ids
(`seedExtras`).

**Variants.**

| Axis | Values |
|---|---|
| Theme | light, paper, calcite, dark, graphite, night, contrast; plus forced colors (Windows high contrast emulation) |
| Width | 360, 768, 1280, 2560, 3440 (heights 780/1024/800/1440/1440) |
| Locale | de, en |
| State | loaded; empty (fresh org); loading (API answers held by a route handler until measured); error (API answers 500/403/timeout from a route handler); long texts (seed with 200-character names, unbroken words, long German compounds); many items (1,000 dashboards, 500 members, 200 sources, 10,000 alert states); edit mode (dashboards, panels); side sheet open; every dialog, menu and popover open (from D-INT) |

The full product would be about 150 routes x 8 themes x 5 widths x 2 locales x 8 states,
about 96,000 page states; too many to run whole. The crawler uses a covering design instead:

- **Gate (per PR, changed areas only):** routes of the changed feature folders, light and dark,
  360 and 1280, en, states loaded and one open dialog/menu. About 4 to 8 minutes.
- **Full (main):** every route, light and dark, all five widths, de and en, states loaded, empty,
  error, long texts. About 40 minutes in 4 workers.
- **Nightly:** every route x all eight theme settings x all five widths x both locales, all
  states; the other themes at 1280 only where they share the layout with light/dark (themes
  change colors, not boxes: the layout checks run once per layout, the color checks per theme).
  About 3 hours.

**Detectors per page state** (in the page, measured once the page holds still; judged in Node as
plain functions with unit tests, as `layout-rules.ts` does):

| Id | Detector | What it finds | How |
|---|---|---|---|
| UI-1 | overlap | text or controls of one layer whose boxes intersect | `getClientRects` of text runs and controls; ignore nested boxes, floating labels and declared stacks (`data-layout="stack"`) |
| UI-2 | stacking | a visible control that is covered | `elementFromPoint` at the center and 4 inset points of each control; a hit outside the control and its descendants is a finding, unless an open popup owns the hit |
| UI-3 | clipping and overflow | horizontal page scroll, content cut by `overflow: hidden`, scrollbars in containers not meant to scroll | scroll width vs client width, innermost cause (existing `overflow.ts`, `clipping.ts`) |
| UI-4 | off viewport | content or popups outside the viewport | boxes against the viewport (existing popup rule, extended to every element with content) |
| UI-5 | truncation | text cut by ellipsis, line clamp or overflow without `title`, `aria-label`, `aria-describedby` or a tooltip | existing `truncated` check, now gating |
| UI-6 | target size | controls under 24 x 24 px (WCAG 2.2 AA) everywhere, under 44 x 44 px below 768 px | box size, label and `::after` hit area counted |
| UI-7 | focus visible | a focused control without a visible, neutral focus indicator, or one shown on mouse focus | Tab walk; screenshot crops before/after focus; outline or box-shadow contrast at least 3:1; `:focus-visible` only |
| UI-8 | console | errors, warnings, unhandled rejections, "ResizeObserver loop" | console and `pageerror` listeners; expected messages declared per test with a reason |
| UI-9 | layout shift | CLS over 0.1 after load and after each interaction | existing sentinel, now gating per route (SEN-1..7 in the known-list) |
| UI-10 | accessibility | axe rules (vendored engine) plus our own: one `h1`, landmarks, names of icon buttons, `aria-expanded` toggles | `support/axe.ts`, serious and critical fail |
| UI-11 | screenshot diff | any pixel change | existing visual comparison, extended to the new themes and 3440 in nightly; baselines only by `visual:update` |
| UI-12 | design rules | accent borders, outlines, left bars, glows on selected or active states; one-off colors | computed styles against the design tokens: a border or box-shadow color equal to an accent token on an element with `aria-selected`, `aria-current` or `[data-state=active]` fails |
| UI-13 | translation leaks | an i18n key or English text in the German UI and the reverse | text nodes against the catalogs (`support/i18n.ts`); keys look like `a.b.c` |
| UI-14 | redirect check | old address not redirected, query or hash lost, history entry added | navigate, compare `location`, `history.length` |

Runtime: about 1.5 s per page state for UI-1..UI-10 and UI-12..UI-14, plus about 1 s per
screenshot.

### 2.2 Interaction exploration (D-INT)

| Id | What it finds | How | Stage | Runtime |
|---|---|---|---|---|
| INT-1 | broken controls: a click that throws, logs an error, makes a request that fails or changes nothing | for each control of the page state (buttons, links, menu items, tabs, switches): click, wait until still, record console, network status, DOM change; navigation and destructive actions are recorded but not followed (`data-danger`, method DELETE, confirm dialogs cancelled) | full: every route once; nightly: every state | full about 25 min |
| INT-2 | popups: every dialog, menu, popover, select, date picker and side sheet open, with UI-1..UI-10 run inside | open every control with `aria-haspopup`, `aria-expanded`, `popovertarget` or the kit's `data-layout="popup"` trigger; run detectors; close with Esc; focus must return to the trigger | gate (changed areas), full | included in D-UI |
| INT-3 | keyboard-only paths: unreachable controls, focus traps, focus lost to `<body>`, wrong tab order (jumping backwards in reading order more than once per region) | Tab and Shift+Tab through every page state; Enter/Space on each stop; Esc in every popup | full | 10 min |
| INT-4 | resize and drag | resize the window across all widths with the page open (no layout reflow faults, no overflow mid-way); drag and resize panels in edit mode on the grid, side sheets, splitters; check detectors after each step, and that a drag of 0 px changes nothing | full | 8 min |
| INT-5 | double actions | double-click every submit; existing duplicate-request sentinel must stay quiet | full | in INT-1 |

Determinism: the crawler orders controls by DOM order and a stable key, seeds fixed data, fixes
the clock (`KALZIT_E2E_FIXTURE_NOW`) and runs with reduced motion. Each page state starts from a
fresh page, so one click does not change the next.

### 2.3 Frontend performance (D-FE)

| Id | What it finds | How | Stage | Runtime |
|---|---|---|---|---|
| FE-1 | slow routes | per route: time to first useful paint (the page's main region filled), LCP, total blocking time; CPU throttled 4x and calibrated as `budget.spec.ts` does; budgets per route class (list, dashboard, explore, graph) | full | 10 min |
| FE-2 | slow interactions | INP of the main actions per route (open menu, open dialog, switch tab, filter a list) | full | in INT-1 |
| FE-3 | long tasks | any task over 50 ms after the page is still; long animation frames (existing `long-frame` sentinel, now gating) | full | in D-UI |
| FE-4 | memory growth | navigate a fixed cycle of 20 routes 10 times; JS heap after forced GC (`HeapProfiler.collectGarbage` over CDP), DOM node count and listener count; growth over 10 % between cycle 2 and 10 fails; detached DOM trees counted | full | 6 min |
| FE-5 | graph frame times | Sigma canvas at 1k, 10k, 100k nodes (the 100k path uses server aggregation and level of detail, PLAN section 15): first draw, pan and zoom frame times p95 over 120 frames; held to `tools/bench/baseline.json` like the existing graph benchmarks | nightly (benchmarks need a quiet machine) | 20 min |
| FE-6 | bundle budgets | start and total size (exists), plus per-route chunk size and the count of chunks loaded for a route | gate (exists, extended) | seconds |
| FE-7 | request count per route | requests a route makes on load; a new duplicate GET or a waterfall deeper than 3 fails | full | in D-UI |

### 2.4 Server performance (D-SRV)

| Id | What it finds | How | Stage | Runtime |
|---|---|---|---|---|
| SRV-1 | query count per request (N+1) | a test-only counter on the sqlx pool (an `after_connect` hook plus a statement counter in the request extension, or a `tracing` layer on sqlx's statement events); every integration test records requests and statement counts; a route whose count grows with the number of rows (seed 10 then 100 items, same request) fails | full | adds about 5 % to the integration tests |
| SRV-2 | latency under load | our own small load driver in Rust (`tools/load`, tokio + reqwest, already dependencies) runs a fixed mix of the main read and write endpoints with 1, 16 and 64 concurrent users for 60 s each; p50/p95/p99 per endpoint, against a baseline file with a ratio check (as `tools/bench/compare.mjs`) | nightly, on SQLite and PostgreSQL | 25 min |
| SRV-3 | slow statements with plans | the load run collects statements over 20 ms from the sqlx slow-statement log, runs `EXPLAIN QUERY PLAN` (SQLite) and `EXPLAIN (FORMAT JSON)` (PostgreSQL) on them, and reports full table scans on tables over 1,000 rows | nightly | in SRV-2 |
| SRV-4 | missing indexes | a static check over every query string in `server/src` (sqlx `query!`-less strings found by a small scanner) run with EXPLAIN against a seeded large database: `SCAN` of a large table without `USING INDEX` fails, unless listed with a reason | full | 3 min |
| SRV-5 | startup time | `kalzit` start to ready (health answers) on an empty, a large (D-DB-5) and an upgraded database, on SQLite and PostgreSQL, Windows and Linux; budget 3 s empty, 10 s large | full | 2 min |
| SRV-6 | resource caps | concurrent query cancellation (client disconnects), memory of a held graph result, connection pool exhaustion: 200 parallel queries to a slow source never take more than the configured pool and return 503 in time | full | 3 min |

### 2.5 Database (D-DB)

| Id | What it finds | How | Stage | Runtime |
|---|---|---|---|---|
| DB-1 | upgrade faults | fixture databases from every released version: 0.6.0, 0.7.0-0.7.5, 0.8.1-0.8.7, SQLite file and PostgreSQL dump each, made once by running that release's binary with a fixed seed script through its API (orgs, users, roles, teams, folders, dashboards of every panel kind, sources, alert rules with states, silences, policies, share links, snapshots, reports, provisioning sets, plugins, AI settings where present). Stored in a fixture repository in the style of `Kalzit-dev/kalzit-visual` (decision D5), fetched once into the cache. The test starts the current binary on each, then checks | full | 8 min |
| DB-2 | integrity after upgrade | after each upgrade: `PRAGMA integrity_check` and `foreign_key_check`; PostgreSQL constraint validation; every seeded object reads back through the API with the same content (a JSON snapshot per fixture, written once by the old binary's API); secrets still decrypt | full | in DB-1 |
| DB-3 | downgrade refusal | the upgraded database with the previous release's binary: refused in words (exists as a unit test, now end to end on every fixture) | full | in DB-1 |
| DB-4 | concurrency | SQLite: 32 writers and readers on the same objects (dashboard saves with versions, alert state writes, audit) for 2 min, no `SQLITE_BUSY` surfaces as an error to a request; PostgreSQL: the same mix, no deadlock error, no lost update (version counters); leader election: two and three servers on one PostgreSQL, kill the leader process (only the PIDs the test started), a new leader within the lease, no alert sent twice, no outbox row lost | full | 6 min |
| DB-5 | large volumes | seed 10,000 dashboards, 2,000 folders, 1,000 users, 100,000 alert states, 1,000,000 audit rows, 50,000 alert history rows; list, search, paginate, delete an org; budgets per request as in SRV-2; retention jobs finish within their window | nightly | 30 min |
| DB-6 | backup and restore round trip | a full backup of an upgraded large database, `kalzit backup restore` into a fresh data directory, API snapshot equal; encrypted archive refuses a wrong key | full | 4 min |
| DB-7 | `kalzit db copy` round trip | every fixture database copied SQLite to PostgreSQL, API snapshot equal, sequences correct (a new object after the copy gets a fresh id) | full (Linux, PostgreSQL container) | 5 min |
| DB-8 | migration lint | each new migration: no change to an applied file (checksum list in the repo), runs on SQLite and PostgreSQL, no `DROP` without a copy step, every new foreign key column indexed | gate (when `server/migrations/` changes) | seconds |

### 2.6 API robustness (D-API)

| Id | What it finds | How | Stage | Runtime |
|---|---|---|---|---|
| API-1 | endpoint inventory | a test-only listing of every route of the axum router (method, path, extractor types) generated by a small macro or table next to `routes/`; a route missing from the inventory fails, as `routes.ts` does for the UI | gate | seconds |
| API-2 | authorization matrix | every endpoint x {anonymous, viewer, editor, org admin, server admin, server owner, custom role, service account, member of another org, public link visitor, snapshot visitor} x {own org, other org}, on seeded resources; expected outcome from a declared table (`server/tests/authz_matrix.rs`, one row per endpoint with the required permission); any 2xx where the table says refused, or any refusal that leaks existence (404 vs 403 per the rule in `authz.rs`), fails | full (gate when `routes/` or `authz.rs` changes) | 6 min |
| API-3 | fuzzing | per endpoint, request bodies and query strings generated from the ts-rs request types (`proptest` strategies from the same types: missing fields, wrong types, huge strings, unicode, negative and huge numbers, deep nesting, unknown fields); a fixed seed per run in full, a new seed each night (a failing seed is written to the finding and becomes a regression test) | full (fixed seeds), nightly (new seeds) | full 10 min, nightly 60 min |
| API-4 | error hygiene | every non-2xx answer from API-2 and API-3: JSON error shape, no stack traces, SQL, file paths, internal hostnames, secret values, source error texts on public pages; a 500 is always a finding | full | in API-2/3 |
| API-5 | limits | body size caps, rate limits of sign-in and self-registration, pagination caps, long-running query timeouts hold under the fuzzer | full | in API-3 |

### 2.7 Soak (D-SOAK)

| Id | What it finds | How | Stage | Runtime |
|---|---|---|---|---|
| SOAK-1 | leaks and drift | the release binary on SQLite and on PostgreSQL with 200 alert rules evaluating every 10 s (with silences and routing to a local webhook sink), 20 reports every 5 min to a local mail sink, live dashboards streaming, the SRV-2 load mix at low rate, graph held results; sampled every minute: RSS, file handles (`/proc/<pid>/fd`, Windows handle count), DB connections, DB file and WAL size, outbox length, task counts from `/metrics`. Fail on a sustained slope over the last two hours (linear fit, threshold per resource) or any error in the log | nightly on the weekend or on demand before a release (decision D3) | 4 to 8 hours |

### 2.8 Windows and offline (D-WIN)

| Id | What it finds | How | Stage | Runtime |
|---|---|---|---|---|
| WIN-1 | paths with spaces and non-ASCII | data directory, config, backup target and plugin folder under `C:\Kalzit Test\Daten ä` in the Windows integration run | full (Windows) | 3 min |
| WIN-2 | DPAPI and key sources | start with the key from DPAPI, from `KALZIT_SECRETS_KEY`, from the key file fallback; secrets written under one source read under the same after restart | full (Windows) | 2 min |
| WIN-3 | service lifecycle | MSI install, service start, stop, restart with a held lock, upgrade from the previous MSI over a 0.8.7 data directory, uninstall keeps data | on demand (`--msi`, decision D6) | 10 min |
| WIN-4 | offline mode | the whole crawler's full run with outbound network blocked (Playwright `route` blocks every non-localhost request; on the server a proxy setting pointing nowhere): no request leaves, no page waits on one, no console error | full | in D-UI |

## 3. Order, cut and how findings are handled

The kit migration stays in 0.8.8, so the detectors come first and guard it: each area's kit PR
must pass the gating detectors for its routes, and the full crawl runs on the finished state.

### 3.1 Order (yield per effort first)

| Step | PRs (each one builder task, at most about a day) | Why first |
|---|---|---|
| 1. Crawler base | **S1** route list from the router incl. #618 addresses and the `legacy.ts` redirect table (UI-14); **S2** variants (7 themes + forced colors, 5 widths, 2 locales) and states loaded/empty/error/loading via route handlers; **S3** the ratchet: known-list per detector, verdict unit tests, gate/full/nightly selection by changed folders | everything else plugs into it |
| 2. Layout detectors gating | **S4** UI-1 overlap + UI-2 stacking (`elementFromPoint`); **S5** UI-3/4/5 overflow, off viewport, truncation; **S6** UI-6 target size + UI-7 focus visible + UI-12 design rules; **S7** UI-8 console + UI-9 layout shift + UI-13 translation leaks gating | most visible bugs, cheap; guards the kit PRs |
| 3. Popups and interaction | **S8** INT-2 every popup open with detectors inside; **S9** INT-1 click every control; **S10** INT-3 keyboard paths; **S11** INT-4 resize and drag | finds the bugs pages at rest hide |
| 4. Kit areas | each kit area PR (#622, #623, the kit branches) runs S4-S8 for its routes in the gate; its known-list entries must go down, never up | the migration under guard |
| 5. Database | **S12** fixture maker (old binaries, seed script, API snapshot) for 0.6.0..0.8.7; **S13** DB-1/2/3 upgrade, integrity, downgrade; **S14** DB-6/7 backup and copy round trips; **S15** DB-8 migration lint | upgrades hit every user once per release |
| 6. API | **S16** API-1 inventory; **S17** API-2 authorization matrix (in two PRs by area if needed); **S18** API-3/4/5 fuzzing and error hygiene | security and correctness, mechanical once the inventory exists |
| 7. Performance | **S19** SRV-1 query count; **S20** FE-1/2/3/7 route timings; **S21** FE-4 memory; **S22** `tools/load` SRV-2/3/4/5 on both databases; **S23** DB-4 concurrency; **S24** DB-5 large volumes; **S25** FE-5 graph frame times | needs the quiet nightly slot |
| 8. Long runs and Windows | **S26** WIN-1/2/4; **S27** SOAK-1; **S28** nightly runner script (`tools/local-ci/nightly.sh`, holding `run.lock`, posting `local/nightly`, never required by `main`) | last; reuses all of the above |
| 9. Full crawl | the nightly crawl over everything on the finished 0.8.8 state; its findings fixed or moved with a reason before the release PR | the release gate of 0.8.8 |

Detector PRs and fix PRs alternate: when a detector lands with a known-list, its findings become
fix PRs at once (at most three builders at a time, as the working rules say), before the next
detector of the same area.

### 3.2 Recording findings

One file per area: `docs/quality/sweep-088/ui.md`, `interaction.md`, `frontend-perf.md`,
`server-perf.md`, `database.md`, `api.md`, `soak.md`, `windows.md`. One table per file:

| Id | Detector | Where | Severity | Proposed fix | Status |
|---|---|---|---|---|---|
| SW-UI-12 | UI-2 stacking | `/admin/org/members` at 360, dark: row menu covered by the sticky pager | medium | lift the pager out of the list's stacking context | fixed in `abc1234` (#701) |

- Ids `SW-<AREA>-<n>`, never reused. Severity: critical (data loss, security, crash), high
  (a task cannot be done), medium (a person notices it in normal use), low (rare or small).
- The detector's known-list entry names the id; removing the entry is part of the fix PR.
- Status is "fixed in `<commit>` (#PR)" or "not fixed: <reason or release it moves to>".

### 3.3 Fixing

- One fix PR per finding or per tight group (same cause), with the check that would have caught
  it: the known-list entry removed, or a targeted spec or test when the detector cannot see it
  alone. Release note fragment under "Fixed".
- A detector fault (false finding) is fixed in the detector with a unit test of its verdict; it
  is never solved by widening the allow-list without a reason.
- No skip, quarantine, retry or loosened threshold. A finding that flips between runs is a
  detector bug or a product race, and gets a root cause like any other.

### 3.4 Runtime budget

| Stage | Added time | Contents |
|---|---|---|
| Gate | at most +5 min | S1-S8 for the routes of changed folders, light/dark, 360/1280, en, loaded + popups; API-1; DB-8; FE-6 |
| Full (main) | about +75 min | every route, light/dark, 5 widths, de/en, 4 states; INT-1..4; FE-1..4, FE-7; SRV-1, SRV-4..6; DB-1..4, DB-6..7; API-2..5 (fixed seeds); WIN-1, 2, 4 |
| Nightly | about 5 hours | all themes and states; FE-5; SRV-2/3; DB-5; API-3 new seeds; SOAK-1 on weekends |

## 4. Owner decisions

**Approved 13 Dec 2026:** the owner chose the recommended option a for every decision, D1 to D10.

Each with the recommended option first; the chosen option is marked.

1. **Nightly runtime budget.** Chosen: a.
   a. Up to 5 hours, starting 00:30, inside the Windows Update active hours (PG-7) so no restart
   cuts it, and done before the morning gates (recommended). b. Up to 2 hours (the all-theme
   crawl moves to weekly). c. No nightly; everything in the full suite (adds hours to each main
   run).
2. **Where the nightly runs.** Chosen: a.
   a. On the owner's machine, holding `run.lock`, started by a scheduled task, posting
   `local/nightly` to main (not required for merges) (recommended). b. On GitHub's runners by
   hand (`gh-run.sh`); no quiet machine for timings, so FE-5, SRV-2 and SOAK-1 would stay local.
   c. A separate machine later (PG-7).
3. **Soak schedule.** Chosen: a.
   a. Weekends (Saturday night, up to 8 hours) and before each release (recommended).
   b. Every night, 4 hours (no time left for the crawl). c. Before releases only.
4. **What is mandatory in the gate.** Chosen: a.
   a. Light and dark at 360 and 1280, en, loaded and every popup, for changed routes; all other
   themes, widths, de and states in full and nightly (recommended). b. Add 2560 and de to the
   gate (+4 min). c. All widths and themes in the gate (+40 min; breaks the 30-minute gate).
5. **Where the version fixtures live.** Chosen: a.
   a. A fixture repository like the visual baselines (`kalzit-visual` pattern: a lock file names
   the commit, fetched once into the cache), made by a script that runs each release binary
   (recommended). b. In this repository under `server/tests/fixtures/upgrade/` (about 30 MB with
   PostgreSQL dumps). c. Made fresh in CI from release downloads each run (needs network; against
   offline-first).
6. **MSI and service test (WIN-3).** Chosen: a.
   a. In the nightly once a week, since it installs a service on the machine that hosts the demo,
   and in the release gate (recommended). b. Only in the release gate (`--msi`, as now).
   c. Every nightly.
7. **Themes in the screenshot diff.** Chosen: a.
   a. Light and dark for every screen in full; all seven themes and forced colors for every
   screen at 1280 in the nightly (recommended). b. Every theme at every width (5x the baselines
   to review). c. Light and dark only, other themes by the color checks alone.
8. **Severity that blocks the 0.8.8 release.** Chosen: a.
   a. Every critical and high finding fixed; medium fixed or moved to 0.8.9 with a reason; low
   may move (recommended). b. Every finding of the gating detectors fixed. c. Critical only.
9. **When the sweep is done.** Chosen: a.
   a. Release 0.8.8 when steps 1-7 are merged and the nightly crawl over the finished kit
   migration has run clean (or listed with reasons) twice in a row; soak and Windows detectors
   may land after the release if they are not ready (recommended). b. Only when every step,
   soak included, is merged. c. On a fixed date with what is ready.
10. **Accessibility engine.** Chosen: a.
    a. Keep the vendored axe-core (already a dev dependency, MPL-2.0, runs offline) and add our
    own rules beside it (recommended). b. Write our own rule set only (clean-room purity, months
    of work). c. axe only, no own rules.
