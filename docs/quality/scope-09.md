# 0.9 work list (2026-12-22)

0.9 is for bugs and speed, every small thing, and comes as three releases (owner decisions
2026-12-22). A small patch came in between (owner decision 2026-12-30). On 2026-12-31 the owner moved
the features planned for 0.9.3 into 0.9.2, added more to it, and gave 0.9.3 a main feature of its own:

- **0.9.0** data source tests, bugs and performance, and first of all the phone layout of the
  dashboard list and the dashboard view (M-7 to M-13, approved for 0.8.9 and not built).
- **0.9.1** a patch with one topic: on Windows the service starts again after `kalzit secrets rotate`
  and after `kalzit backup restore` with plugins (#932).
- **0.9.2** the whole UI on the own UI kit; the customisable Start page (moved from 0.9.3), the
  redesign of Ask (the AI chat, board `Ask091.dc.html`) and of Explore (board `Explore091.dc.html`),
  and a design pass over every screen, whose findings are shown to the owner and then built with the
  kit move (owner decisions 2026-12-30). Since 2026-12-31 (owner decisions) also the three features
  that were planned for 0.9.3: chart picker, more freedom for the sign-in page, all queries of a
  report in one CSV (#677). New the same day: every page on the full width (board
  `FullWidth.dc.html`, #1043); a UI that feels faster to the touch; a bug hunt over the whole UI;
  cross-filtering, where a mark in one panel filters the others (board `CrossFilter092.dc.html`,
  #1048, approved 2026-12-31); and working together, with profile pictures, presence bubbles, comments
  and several people editing a dashboard at once (board `Together092.dc.html`, #1046, approved
  2026-12-31).
- **0.9.3** a drawing panel of our own: people draw their own diagrams, such as network plans, and tie
  them to live data (board `DrawPanel093.dc.html`, #1050, approved 2026-12-31). Drawings in reports,
  file import and drawing together follow in 0.9.4.

The database schema of 0.9.1 is that of 0.9.0.

AI for graphs (#616) and the VictoriaLogs and VictoriaTraces sources move to 0.10.

Checked against `origin/main` at `ebe316015` by reading code; nothing was run. "Checked: no" means
the row is taken from its source and could not be settled by reading. Left out: what 0.8.9
fixes (#752 to #757 and FR-50, 51, 53, 55, 69, 70, 75, 87 to 92, 95; all merged since). Rows whose
release says 0.8.9 were settled there after this list was made. Severity: high, medium, low.
Effort: S up to half a day, M one or two days, L more.
Release "0.9.2 (kit)": a fix that needs the kit move of the same part and may wait for it.

## Summary

| Group | Rows | 0.9.0 | 0.9.2 | 0.9.3 | High | Medium | Low |
|---|---|---|---|---|---|---|---|
| Features | 7 | 0 | 6 | 1 | - | - | - |
| UI kit | 15 | 0 | 15 | 0 | - | - | - |
| Performance | 14 | 14 | 0 | 0 | 4 | 5 | 5 |
| Reliability | 6 | 6 | 0 | 0 | 0 | 3 | 3 |
| UI | 85 | 78 | 7 | 0 | 5 | 25 | 55 |
| Server and data sources | 10 | 9 | 0 | 0 | 0 | 3 | 7 |
| Tests and CI | 76 | 75 | 1 | 0 | 8 | 38 | 30 |
| Dependencies | 11 | 11 | 0 | 0 | 0 | 2 | 9 |
| Data source tests | see `tests/datasources-09.md` | yes | - | - | - | - | - |
| Total | 224 | 193 | 29 | 1 | 17 | 76 | 109 |

The counts are from the day of the list, except that its four features have moved to 0.9.2 and three
were added on 2026-12-31 (cross-filtering, working together, drawing panel). The topics of that day
without a row (full width, faster to the touch, bug hunt) are not counted. Since then seven rows of
0.9.0 were settled in 0.8.9 (TR-3, TR-4, TR-6, 748-N2, 752-7, 754-R1, 754-R2), and five UI rows were
added for what 0.8.9 left open of FR-44, FR-47, FR-88, FR-92 and FR-97; the table counts neither.
With the release of 0.9.0, the 114 rows it did not get to moved to 0.9.2 and say so in their row;
the reviews of its last pull requests added the rows UW-D1a to UW-D1c, RO-3, 914-3 to 919-6. Two
rows are owner questions (TG-6, #680) and have no release. One row may stand for several ids or many
places (the known lists). No open exploitable security hole was found in these sources; this was no
security review.

Suggested order per release: at the end of this file.

## Features

| Feature | Board | State (`docs/design/blueprint/README.md`) | Effort | Release |
|---|---|---|---|---|
| Chart picker with live previews, variants, new panel types | `ChartPicker09.dc.html` | approved 2026-12-19 (D1 to D19) | L | 0.9.2 (moved from 0.9.3 on 2026-12-31) |
| More freedom for the sign-in page | `SignIn09.dc.html` | approved 2026-12-19 (D1 to D21) | L | 0.9.2 (moved from 0.9.3 on 2026-12-31) |
| All queries of a report in one CSV (#677) | none; `Reports.dc.html` and `Redesign089.dc.html` do not draw it | no board | S | 0.9.2 (moved from 0.9.3 on 2026-12-31) |
| Cross-filtering between panels | `CrossFilter092.dc.html` (#1048) | approved 2026-12-31 (D1 to D15) | L | 0.9.2 (added 2026-12-31) |
| Working together: profile pictures, presence, comments, editing at the same time | `Together092.dc.html` (#1046) | approved 2026-12-31 (D1 to D20) | L | 0.9.2 (added 2026-12-31) |
| Drawing panel: own diagrams such as network plans, tied to live data | `DrawPanel093.dc.html` (#1050) | approved 2026-12-31 (D1 to D15) | L | 0.9.3 (added 2026-12-31); drawings in reports, file import and drawing together in 0.9.4 |
| Customisable Start page | `Start089.dc.html` | approved 2026-12-15 (D1 to D25), changed 2026-12-29 to the grid and width of the dashboards; no `start_blocks` switch or code on main yet; plan below | L | 0.9.2 |

## Start page: build plan (0.9.2)

Board `Start089.dc.html`, approved 2026-12-15, changed 2026-12-29: Start behaves like the dashboards
(whole width at every window size, the same 24-column grid, one column on phones). Moved from 0.9.3
to 0.9.2 by the owner on 2026-12-30. The numbers are the board's (frame 20); steps that would be too
large or that can start earlier are split into a, b, c.

Rules for every PR:

- Built only from the kit; a missing part goes into the kit first, with its test and gallery entry.
  Neither baseline may go up.
- Everything people see stays behind the code switch `start_blocks` until step 15. The switch is
  the small file of Redesign089 brought back (`ui/src/lib/switches.ts` and
  `ui/e2e/support/switches.ts`, removed with #739). Server routes are not behind it.
- New Start code lives in `ui/src/features/start/` and loads lazily. Today's `HomePage` is part of
  the first page load; the new one must not be, and panels and graphs load only with their block.
- A block's height is known before its data (`e2e/load-shifts.spec.ts` covers Start).
- Every new route: `docs/api/start.md`, a row in `server/src/routes/access_matrix.rs`, a thing in
  `server/tests/route_world`, SQLite and PostgreSQL. No new permission.
- Catalog limits are raised by the rule in `ui/bundle-budget.json` (measured plus 5 %).

Effort as above: S up to half a day, M one or two days, L more. Lines are estimates, tests included.

| PR | Scope | Files | Tests | Needs | Effort |
|---|---|---|---|---|---|
| 1 | Server: own views, the document check, Kalzit's default, filtering by rights | table `start_views` as an addition (`server/migrations/additions/`, so the release before still opens the database), new `server/src/start/`, `server/src/routes/start.rs`, `db_copy.rs` (`TABLES`), `stored_forms.rs`, `docs/api/start.md`, generated shapes | new `server/tests/shell/start.rs` (part of the suite `shell`): limits (8 views, 24 blocks, 6 panels, 64 KB), minimum size and settings per type, stale version, another person's view is 404, service account 403, rows go with the person, team and organization; access matrix; `db_copy` | - | L, 1,500 |
| 2a | Grid engine with a minimum size per item, moved out of the dashboards | `features/dashboards/gridEngine.ts` and `gridSnap.ts` to `ui/src/lib/grid/`, the old files re-export, so no dashboard file changes | the engine's tests move along; new ones for minimum sizes; dashboards unchanged | - | S, 300 |
| 2b | Kit parts `StartBlock` (header, menu, five states), `FitList` (as many rows as fit, "3 more", two or three columns from 40rem and 72rem), `StatusDot` | `ui/src/components/`, `kitGallery/`, README of the kit | unit tests per part; gallery pictures; no size committed inside a ResizeObserver callback (RO-1) | - | M, 700 |
| 2c | Kit part `BlockGrid`: drag, resize, giving way, keys, announcements, one column on phones; the dashboards use it | `ui/src/components/BlockGrid.tsx`; `DashboardGrid.tsx`, `PanelCard.tsx`, `dashboards.css` | all dashboard grid tests and `grid-reflow`, `dashboard-edit-glitches`, `edit-mode`, `phone-dashboards` pass unchanged; pictures without a difference | 2a, #796 merged | L, 1,200 |
| 3 | Start behind the switch, view only: head, grid, Favorites, Recently used, Quick actions | `features/start/` (page, api, block registry), `app/router.tsx`, i18n area `start`, switch files | unit tests per block; e2e `start-blocks.spec.ts` as editor, viewer and without rights at 360, 800, 1280 and 3440 px | 1, 2b, 2c | L, 1,000 |
| 4 | Customise mode: move, resize, remove, undo and redo, Done, Discard, leaving, version conflict; `SaveBar` on top with room for tools | `features/start/edit/`, `components/SaveBar.tsx`, `shortcuts/builtins.ts` | reducer tests (50 steps); e2e by pointer and by keyboard; conflict of two devices | 3 | L, 1,000 |
| 5 | Catalog, block menu and settings; blocks Note and Folder; `Drawer` without the dimmed page | `features/start/catalog/`, `features/start/blocks/`, `components/Drawer.tsx` | first free place, only allowed blocks, undo of settings; a note never becomes HTML; focus back after Escape | 4; #781 for "which kinds" | L, 1,100 |
| 6a | Server: `GET /start/attention` | `server/src/start/attention.rs`, `docs/api/start.md` | one kind per right; people without rights on a rule's source see only state and count; bounded number of queries | 1 | M, 700 |
| 6b | Blocks Needs attention, Alert rules, Reports | `features/start/blocks/` | unit tests; e2e with a firing rule and a failed report | 5, 6a | M, 700 |
| 7a | `PanelPicker` (dashboard and panel) taken out of the report editor | `features/reports/ReportEditorPage.tsx`, a shared part in `features/dashboards/` | the report editor's tests unchanged | - | S, 300 |
| 7b | Panel block, its range, variables and refresh, the limit of six, "Pin to Home" | `features/start/blocks/Panel.tsx`, `PanelCard.tsx` (`PanelBody`), `PanelMenu.tsx` | same drawing path as the dashboard (one unit test and one picture side by side); paused when hidden; a viewer without `datasources:query`; lost rights name nothing | 5, 7a | L, 900 |
| 8a | Server and lists: stars for analyses | table `analysis_stars` as an addition, `routes/analyses.rs`, `db_copy.rs`, `docs/api/analyses.md`, star button in the analyses list | limit of 1,000, 404 without read right (taking a star away always works, as for dashboards), star gone with the purge; access matrix | #772 for the star button | M, 500 |
| 8b | Blocks Analyses and Graph view; analyses in Favorites and Recently used | `features/start/blocks/`, a quiet mode of the graph surface | up to 2,000 nodes drawn, groups above; no graph code before the block is on screen | 5, 8a | M, 700 |
| 9a | Server: `GET /start/activity` | `server/src/start/activity.rs`, `docs/api/start.md` | every entry only with its read right; restricted folders; foreign team 404; at most 14 days and 20 entries; never the audit log | 1 | M, 700 |
| 9b | Blocks Activity, From you, Your data | `features/start/blocks/` | unit tests; e2e as viewer and editor | 5, 9a | M, 600 |
| 10 | Several views: tabs, menu, new view, delete and reset with undo, `view=`; `Tabs` with a menu per tab, room for "+" and reordering | `features/start/views/`, `components/Tabs.tsx`, `shell/CommandPalette.tsx` | eight views, last view cannot go, Back and Forward, view remembered per device | 4, #792 merged | L, 900 |
| 11 | Default of the organization: routes, Administration > Start, "View as", number of followers, audit | `server/src/routes/start.rs`, `features/admin/routes.tsx` and `nav.ts`, `features/start/admin/` | `org:write` on every route, GET included; standard roles; audit without content; followers as numbers only; e2e for following and for an own copy | 5 | L, 1,300 |
| 12 | Default of a team | team routes in `server/src/routes/start.rs`, a section in `features/admin/org/TeamPage.tsx` | `teams:write` or Team-Admin, 403 and 404 like the other team routes; order person, team, organization, Kalzit | 11, #785, #790 and #781 merged | M, 600 |
| 13 | Blocks Learn and First steps, the empty states; the card in the sidebar goes (behind the switch) | `features/start/blocks/`, kit part `StepList`, `shell/SetupChecklist.tsx`, `setupSteps.ts` | new installation, member without rights, emptied view; tips switched off | 5 | M, 600 |
| 14 | Phone: customise as a list, its own order; pictures per theme and width | `features/start/phone/`, `e2e/visual/screens.ts` | `e2e/glitch-rules.spec.ts` with `e2e/phone-rules.known.json`, `phone-touch`, 44 px targets, nothing scrolls sideways; pictures at 360, 800, 1280, 1920 and 3440 px | 5, 10 | M, 700 |
| 15 | Switch on: switch and old Start removed, handbook page, shortcuts help, README pictures, release note | delete `pages/HomePage.tsx`, `shell/StartCards.tsx`, the `.start*` rules of `shellUx.css` and unused texts and queries of `startData.ts`; handbook; `docs/glossary.md` | complete suite; page guards over every Start state; first page load smaller than before | all | M, mostly removals |

Routes, all under `/api/orgs/{orgId}` (details in frames 18 and 19 of the board):

| PR | Route | Who |
|---|---|---|
| 1 | `GET /start`; `POST /start/views`; `PUT /start/order` | member; service accounts get 403 |
| 1 | `GET, PUT, DELETE /start/views/{viewId}`; `POST /start/views/{viewId}/reset` | the view's owner, else 404 |
| 6a | `GET /start/attention` | member; each kind with `alerts:read`, `reports:read`, `dashboards:share`, `datasources:read` or server admin |
| 8a | `PUT, DELETE /analyses/{analysisId}/star`; `GET /analyses?starred=true` | `PUT`: read right on the analysis; `DELETE`: member; the list `analyses:read` |
| 9a | `GET /start/activity` | member; each entry with its read right |
| 11 | `GET, PUT, DELETE /start/default`; `GET /start/default/followers` | `org:write` |
| 12 | `GET, PUT, DELETE /teams/{teamId}/start/default` | `teams:write` or Team-Admin of the team |

Order:

- **At once, side by side:** 1, 2a, 2b, 7a and the server part of 8a. None touches a file of an open
  kit PR except the kit's README, gallery, guards and baselines.
- **After 1:** 6a and 9a, next to the UI steps. **After #796 and 2a:** 2c. **After
  #772:** the star button of 8a.
- **One after the other:** 2c, 3, 4, 5. This is the longest chain; nothing shortens it.
- **After 5, side by side:** 6b, 7b, 8b, 9b, 11, 13. 10 may start after 4. They share only the block
  registry and the catalog of texts; each adds its own file per block.
- **Then:** 12 after 11, 14 after 10, and 15 last.

What happens with the kit move:

- **#791** (Start, handbook, help, usage, status pages) merges as it is. Its Start part is five
  replaced buttons and links in `HomePage.tsx`; today's Start stays in use until step 15 and is then
  deleted. Nothing more of today's Start is moved to the kit: what is left there (chips, tiles, cards
  and the setup card) goes with step 13 and 15.
- **#796** (dashboard view) merges before 2c, because both change `DashboardGrid.tsx` and `PanelCard.tsx`;
  **#772** before the star button of 8a (`AnalysesPage.tsx`), **#792** before 10
  (`Tabs.tsx`) and **#785**, **#790** and **#781** before 12 (all three change `TeamPage.tsx`). **#781** is wanted before 5.
- **K-15** (both baselines at zero) needs step 15.

## Data source tests

Many more tests for all data sources and testing to industry standards; the details are in
`docs/quality/tests/datasources-09.md` (written separately, merged on its own). Release 0.9.0.

Not proven, and without a release: BigQuery, Snowflake and Databricks were never tested against the
real service, large whole numbers in their JSON columns included, as there are no accounts for them
yet. Whole numbers beyond 64 bits inside a JSON cell still lose digits, for every source.

## UI kit

Goal: every screen built from `ui/src/components`, `kitBaseline.json` at zero and then removed, so
`kit.test.ts` allows none; the same for `rawBaseline.json` (board KitCss087, step G). On main:
1,324 hand-written kit classes in 202 files and 681 raw elements in 197 files.

| Id | Area (one or two small PRs each) | Kit classes | Raw elements | Effort | Before | Release |
|---|---|---|---|---|---|---|
| K-1 | Panel editor, inspector, query options | 74 | 36 | M | chart picker | 0.9.2 |
| K-2 | Auth pages | 68 | 31 | M | sign-in freedom | 0.9.2 |
| K-3 | Reports and sharing | 25 | 21 | S | one-file CSV | 0.9.2 |
| K-4 | Start, shell, explore, handbook, help, logs, alerting, usage and the rest | 61 | 58 | M | Start page | 0.9.2 |
| K-5 | Dashboard settings and variables | 127 | 42 | M | - | 0.9.2 |
| K-6 | Dashboards: toolbar, dialogs, lists, playlists, versions (2 PRs) | 145 | 115 | L | UI fixes there | 0.9.2 |
| K-7 | Data sources (2 PRs) | 207 | 77 | L | UI fixes there | 0.9.2 |
| K-8 | Verwaltung: organisation, server, SSO (2 PRs) | 135 | 36 | M | - | 0.9.2 |
| K-9 | Settings, security, preferences, organisation switch | 92 | 43 | M | SEN-6 | 0.9.2 |
| K-10 | Steps (analysis) and documents (2 PRs) | 114 | 46 | M | - | 0.9.2 |
| K-11 | AI | 62 | 52 | M | - | 0.9.2 |
| K-12 | Graph panel and paths (KIT-03, KIT-10) | 57 | 51 | L | graph UI fixes | 0.9.2 |
| K-13 | Saved analyses, pattern builder, plugins (2 PRs) | 109 | 53 | M | - | 0.9.2 |
| K-14 | Other panels | 48 | 20 | M | - | 0.9.2 |
| K-15 | Guard at zero: remove both baselines, scan local class families and literal colours (KIT-01) | - | - | M | last | 0.9.2 |

Missing components: the list in board KitCss087 (frame 8: fields, Table, Tag, Popover, Drawer,
Disclosure, Pagination, Progress, Avatar, Kbd) is built. Candidates still without a kit component,
to confirm per area PR: file upload (7 files use `type="file"`), colour field (`ColorField`,
KIT-10), date field and calendar (`DateField`, `RangePopover`), paged or searchable and multi
select (`PagedSelect`, `VariableMultiSelect`), the admin `Dialog` wrapper (to be dissolved). The
boards ChartPicker09 and SignIn09 may need further ones (tiles). Start089 needs `BlockGrid`,
`StartBlock`, `FitList`, `StatusDot` and `StepList`, and variants of `SaveBar`, `Drawer` and `Tabs`
(build plan above).

The ids KIT-02 to KIT-09 of `ui-kit/adoption-087.md` (chips, own dialogs and menus, tabs,
segmented controls, badges, one tooltip) are covered by the area rows.

## Performance

| Id | Source | What | Sev. | Effort | Checked | Release |
|---|---|---|---|---|---|---|
| PERF-T1 | performance/sources-and-timeouts | Waiting for a slot and running the query share one timeout; the error does not say which | high | M | yes | 0.9.0 (#823); one deadline for Jira and Zabbix, and in the error how far they had come: 0.9.2 |
| PERF-U1 | same | One queue of six panel requests for the whole UI: slow panels hold up fast ones | high | S | yes | 0.9.0 (#823) |
| PERF-U2 | same | Auto refresh restarts a query that is still running, so a slow panel may never finish | high | S | no | 0.9.0 (#823) |
| PERF-C1 | same | HTTP sources start without the query cache; equal queries in flight are not joined | high | M | partly | 0.9.0 (#823, #866) |
| PERF-J1 | same | Jira time series still read every issue (step 4) | medium | M | yes | 0.9.0 (#838) |
| PERF-U3 | same | Every variable change reruns every panel | medium | M | no | 0.9.0 (#823) |
| PERF-H1 | same | Outbound HTTP without gzip and HTTP/2 | medium | S | yes | 0.9.0 (#857: gzip; HTTP/2 only after a measurement) |
| PERF-Z1 | same | Zabbix asks once per item; long ranges read raw history | medium | M | yes | 0.9.0 (#838) |
| PERF-H2 | same | Prometheus is not told the query deadline (Loki has no parameter for it) | low | S | yes | 0.9.0 (#889) |
| PERF-C2 | same | Source connections and their caches are rebuilt every 10 minutes | low | S | yes | 0.9.0 (#896) |
| PERF-H3 | same | With a network profile every request does its own DNS lookup | low | S | no | after 0.9: a few ms per request, but it changes the check of allowed targets |
| PERF-U4 | same | Large answers are sent uncompressed: the UI's own files are packed in 0.9.0, answers of the API later (performance/compressing-answers.md). Parsing them in a worker: measured, not built; copying the result back holds the page as long as parsing or longer in Chromium (20 MB of documents: 122 ms instead of 65 ms) | low | S | yes | 0.9.0 (#876), answers of the API later |
| PERF-U5 | profile of a large time series | A large result was drawn as SVG and then again while the chart's code loaded; Trend worked its lines out on every pointer move: fixed (#875). Open: a stacked chart with filled areas of 100,000 rows holds the page for about 1.4 s when it is drawn without a graphics card, outside the scripts. That part moves to a later version and is measured with a graphics card first | medium | S | yes | 0.9.0 (#875), the open part later |
| FR-93 | ui/final-run-089 | Graphs hold the page for up to 3 s after an answer: no algorithm runs in the browser, the time goes into drawing (found in #753); profiled in performance/graph-drawing-090.md, fixed in part (GD-1 to GD-4); GD-5, very large graphs without a graphics card, moved to a later release (decided 2026-12-28) | medium | L | yes | 0.9.0 (#839), GD-5 later |
| 811-5 | review of #811 | A panel whose refresh was left out loses its data when it is opened alone (View) and on the way back: the card starts with the latest run; the run a panel shows has to live above the card | low | M | yes | 0.9.x |
| SEN-11 | ui/sentinels | Long frames on first load and in Explore | low | M | no | 0.9.2 (not done for 0.9.0) |
| SN-1 to SN-14 | performance/snappy-092 | How fast the UI answers a person: first opening of dialogs and the panel editor, the session check before each page, alert rules, first visits, sign-in, search, flashes; with limits and a guard | high | L | yes | measured for 0.9.2; done in #1067 (e18d03850): SN-1, 2, 5, 7, 8, and in part SN-3 (parts 1 and 2) and SN-9; open: SN-4, 6, 10 to 14, the rest of SN-3 and SN-9, and the list of 300 over its guard limit |

## Reliability

| Id | Source | What | Sev. | Effort | Checked | Release |
|---|---|---|---|---|---|---|
| RO-1 | ui/resize-observer, test audit TR-8 | Sizes are still committed inside the ResizeObserver callback; the loop error keeps ending tests | medium | M | yes | toolbar and selects 0.9.0 (#918), rest 0.9.2 |
| RO-3 | ui/resize-observer | `SegmentedControl` changes its layout inside its own size report; found by reading, no test failed on it | low | S | no | 0.9.2 |
| 918-1 | review of #918 | A time range that was asked for but never shown stays remembered for the next press on "Back", "Forward" or "Zoom out" | low | S | yes | 0.9.2 |
| SEN-8 | ui/sentinels | Focus falls to the page after some dialogs close | medium | M | yes | 0.9.0 (#824) |
| SEN-9 | ui/sentinels | Focus is lost when a menu or the time picker closes on its own | low | M | no | 0.9.0 (#847) |
| SEN-10 | ui/sentinels | Passkey options are requested twice on sign-in | low | S | no | 0.9.2 (not done for 0.9.0) |
| 754-11 | review of #754 (FR-14) | Whether "No data" is the right rule state on a panel that draws a series was never checked | medium | S | no | 0.9.2 (not done for 0.9.0) |
| RP-12 | review follow-ups | Layout shift on the alert rule editor, closed without a fix; seen again on 2026-12-22, up to 0.169 on Linux and Windows; fixed in #805 | low | S | no | 0.9.0 (#805) |

## UI

| Id | Source | What | Sev. | Effort | Checked | Release |
|---|---|---|---|---|---|---|
| UI-1 | ui/ui-testkit-interactions | Kiosk and TV mode: hidden sidebar and top bar stay in the Tab order | high | S | yes | 0.9.0 (#847) |
| #680 | GitHub issue | In edit mode the panel menu button also selects the panel and opens "Selected" (today on purpose; needs a UX call) | medium | S | yes | owner's decision (not done for 0.9.0) |
| UW-D1 | ultrawide/dashboards | Wide time axes show times without dates when ticks are under a day apart | high | M | yes | 0.9.0, fixed (#916): the day stands under the first label and under the first of each new day |
| UW-D1a | review of #916 | PDF reports: time axes over midnight show times without dates for ranges up to two days (`server/src/reports/pdf.rs`, `time_ticks`) | low | S | yes | 0.9.2 |
| UW-D1b | review of #916 | Narrow heatmap (plot under about 220 px) with midnight close to the right edge: the dated label can touch the one before it | low | S | yes | 0.9.2 |
| UW-D1c | review of #916 | Time axes over a year or more write day and month without the year | low | S | yes | 0.9.2 |
| M-7 | ui/mobile-2026-12 | Phones: the dashboards side panel pushes the first dashboard below the fold | high | M | yes | 0.9.0 (#818) |
| M-12 | same | Phones: the dashboard toolbar takes several rows; the approved "Filter" sheet is missing | high | L | yes | 0.9.0 (#818) |
| KL-focus | `e2e/focus-rings.known.json` (UT-13, UT-14, UI-13, TG-1) | Cut focus rings: 97 when this list was made, 78 entries over 18 elements before the fix | high | M | yes | 0.9.0 (#825) |
| UI-13 | ui/ui-testkit-interactions | Cut focus rings, what #825 left: the dialogs of the sign-in providers and widths other than 1280 and 1500 px were not checked | low | S | no | 0.9.2 |
| KL-tap | `e2e/phone-rules.known.json` | 30 phone targets under 44 px | medium | M | yes | 0.9.2 (not done for 0.9.0) |
| KL-tiny | same, M-20 | 22 phone targets under 24 px (breadcrumb, panel menu, alert badge, star) | medium | M | yes | 0.9.2 (not done for 0.9.0) |
| KL-frames | `e2e/frames.known.json` | Data source table checkboxes stick out of the cell at 360 px; fixed in #914, the list is empty (#920) | low | S | fixed | 0.9.0 |
| KL-wrap | `e2e/glitch-rules.known.json` | A trace query option wraps at 900 px | low | S | yes | 0.9.2 (not done for 0.9.0) |
| SEN-1 | ui/sentinels, UT-7 | Start page jumps while data loads; fixed in #805 | medium | M | partly | 0.9.0 (#805) |
| SEN-2 | same, UT-10 | Audit log filters and pager move on load; fixed in #805 | medium | S | partly | 0.9.0 (#805) |
| SEN-3 | same, UI-6 | Usage cards jump in (largest shift); fixed in #805 | medium | S | partly | 0.9.0 (#805) |
| SEN-4 | same, UI-14 | Service account grid moves on load; fixed in #878 | low | S | fixed | 0.9.0 (#895) |
| SEN-5 | same, UT-6 | Explore jumps when the start help appears; fixed in #805 and, for sources with a query form of their own (traces, Jira), #878 | medium | M | fixed | 0.9.0 (#805, #895) |
| SEN-6 | same, UT-8 | Settings, account and profile cards appear late and push the page | medium | M | partly | 0.9.2 (kit) |
| SEN-7 | same, UT-9 | Members lead, organisation breadcrumb and handbook footer shift | low | S | partly | handbook 0.9.0 (#897), members lead and organisation breadcrumb 0.9.2 |
| M-4 | ui/mobile-2026-12 | Phones: usage, alert history and organisation AI tables scroll sideways | medium | M | yes | 0.9.2 (not done for 0.9.0) |
| M-8 | same | Phones: data source status cards and filters push the list down | medium | M | yes | 0.9.2 (not done for 0.9.0) |
| M-9 | same | Phones: alert rule chips and filters push the list down | medium | M | no | 0.9.0 (#895) |
| M-13 | same | Phones: editing adds a Save row instead of a bottom bar; title cut | medium | M | partly | 0.9.0 (#818) |
| M-23 | same | Phones: panel editor lower pane wider than its box | medium | M | no | 0.9.2 (kit) |
| M-25 | same | Phones: graph tools take three rows and the graph is not fitted | medium | M | no | 0.9.2 (not done for 0.9.0) |
| M-10 | same | Phones: settings pages stack switch, search and select above the heading | low | M | yes | 0.9.2 (not done for 0.9.0) |
| M-11 | same | Phones: the Ask context panel sits under the composer | low | M | no | 0.9.2 (not done for 0.9.0) |
| M-14 | same | Phones: a cut dashboard title is nowhere shown in full (its `h1` is hidden) | low | S | partly | 0.9.2 (not done for 0.9.0) |
| M-18 | same | Phones: the time picker is a tall popover, not a bottom sheet | low | M | yes | 0.9.2 (not done for 0.9.0) |
| UT-3 | ui/ui-testkit | Distribution and document panels scroll but take no keyboard focus | medium | S | yes | 0.9.0 (#824) |
| UI-11 | ui/ui-testkit-interactions | More scroll areas without keyboard focus (handbook search, webhook example) | medium | S | partly | 0.9.0 (#824) |
| UI-8 | same | Explore history button's name leaves out its visible text | medium | S | yes | 0.9.0 (#826) |
| UI-10 | same | Start hint link differs from its text by colour only | medium | S | yes | 0.9.0 (#826) |
| UT-11 | ui/ui-testkit | Panel actions on hover push the alert badge from under the pointer | medium | S | yes | 0.9.0 (#914) |
| UT-17 | same | Sticky side panels in alerts and reports slide under the top bar | medium | S | yes | 0.9.0 (#914) |
| UI-3 | ui/ui-testkit-interactions | Graph canvas search box scrolls sideways | medium | S | no | 0.9.0 (#914) |
| UI-12 | same | Phones: graph details cover the canvas; needs a design decision (a sheet from below with a peek height is a new layout) | medium | M | no | 0.9.2 |
| UT-4 | ui/ui-testkit | Policy tree row's accessible name may not match its text | medium | S | no | 0.9.0 (#826) |
| UT-5 | same | Phones: minimap toggle and "important nodes" may overlap; fixed in `0d5a75ca` (#464) | medium | S | fixed | 0.9.0 |
| UW-D3 | ultrawide/dashboards | Tables spread a few columns over the whole width | medium | M | yes | 0.9.2 (not done for 0.9.0) |
| UW-D4 | same | Panel editor options pane stays 330 px on any screen | low | S | yes | 0.9.2 (not done for 0.9.0) |
| UW-A3 | ultrawide/auth | Help page top bar spans the window over a centred column | low | S | yes | 0.9.2 (not done for 0.9.0) |
| UW-S2 | ultrawide/shell | Toasts sit far from the action on very wide screens | low | S | yes | 0.9.2 (not done for 0.9.0) |
| UW-S3 | same | No text-measure token; hints run past 80 characters | low | M | yes | 0.9.2 (not done for 0.9.0) |
| UW-E2 | ultrawide/explore | Explore query hints stretch over the full width | low | S | yes | 0.9.2 (not done for 0.9.0) |
| PANEL-47 | ui/panel-clipping | Map status line cut in a 2-row panel | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 917-2 | review of #917 | Characters the bundled code font has no glyphs for (Cyrillic, Greek, most arrows, box drawing) are drawn with another system font than before; check how they look next to the code font | low | S | yes | 0.9.2 |
| 917-3 | same | The stand-ins of the code font have no italic faces; the browser slants the upright ones, with the same width | low | S | yes | 0.9.2 |
| UI-18 | ui/ui-testkit-interactions | Phones: an open organisation or account menu keeps its place while the page scrolls; fixed in `4f49ab95` (#553) | low | S | fixed | 0.9.0 |
| UT-21 | ui/ui-testkit | Phones: the time picker's apply row can sit below the fold; fixed in #913 | low | S | fixed | 0.9.0 |
| UI-16 | ui/ui-testkit-interactions | Share link field shows only the start of the address | low | S | yes | 0.9.0 (#914) |
| UI-17 | same | Bar gauge list scrolls sideways by 4 px | low | S | no | 0.9.0 (#914) |
| UI-20 | same | Panel editor table view jumps while scrolling | low | M | yes | 0.9.2 |
| UI-21 | same | Query completion list jumps when the page scrolls | low | S | no | 0.9.0 (#914) |
| UI-22 | same | Chart tooltip stays and jumps while the page scrolls | low | S | no | 0.9.0 (#914) |
| UT-22 | ui/ui-testkit | Phones: "select all" may be focused while out of view; fixed in #913 | low | S | fixed | 0.9.0 |
| UC-2 | ui/components | Many fields are hand-wired instead of the kit `Field` | low | L | partly | 0.9.2 (kit) |
| UC-4 | same | Users, audit log and security card do not use kit `List` | low | M | no | 0.9.2 (kit) |
| UC-6 | same | Three badges use own styles | low | S | yes | 0.9.2 (kit) |
| UIP-13 | ui/ui-pass-086 | Reports use an own segmented control | low | S | yes | 0.9.2 (kit) |
| 747-3 | review of #747 | German says "Schwellenwert" where English says "Limit" (left by decision) | low | S | yes | 0.9.2 (not done for 0.9.0) |
| R672-F5 | review of #672 | The same status text in the slice order list is not announced again | low | S | yes | 0.9.2 (not done for 0.9.0) |
| R668-R4 | review of #668 | Semibold title of the selected panel moves the ellipsis | low | S | yes | 0.9.2 (not done for 0.9.0) |
| R668-R6 | same | Edit mode inspector column has no landmark | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 751-6 | review of #751 | 44 px hit areas of neighbouring tags overlap | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 751-7 | same | A long word in a handbook or auth table widens it on phones | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 754-5 | review of #754 | "changed by X, 9:30" does not say it is today | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 754-10 | same | Audit sizes and durations ignore the regional number format | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 753-2 | review of #753 | End-aligned time picker lacks the fallback placement (accepted then) | low | S | no | 0.9.2 (not done for 0.9.0) |
| 748-N2 | review of #748 | Collapsed tab row margin still applies in `reports.css` | low | S | yes | 0.8.9 (#753) |
| 754-R1 | review of #754 | A doc comment sits above the wrong function | low | S | yes | 0.8.9 (#767) |
| A10 | review of #513 | Organisation tab keys are listed twice | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 744-F5 | review of #744 | Plugin tables stack on their own instead of the kit `Table` | low | M | yes | 0.9.2 (kit) |
| IC-1 | icons/board | Four icons missing from the icon board inventory | low | S | yes | 0.9.2 |
| DE-09/10/11/19 | i18n-de/industry-standard | Single left-over German words (Serien, Geheimnisse, Mails, Werte-Liste) | low | S | yes | 0.9.2 (not done for 0.9.0) |
| DE-01/15 | same | Rest of the approved wording list only sampled | low | S | no | 0.9.2 (not done for 0.9.0) |
| D-31 | handbook/audit | Import step is "Summary" in English, "Bericht" in German | low | S | yes | 0.9.2 (not done for 0.9.0) |
| B-2 | same | Graph step limit hint may name an old settings path | low | S | no | 0.9.0 (#915) |
| H-9 | same | Handbook layout never checked in a live browser at all widths | low | S | no | 0.9.2 (not done for 0.9.0) |
| RG-18 | rights/audit | Team member lists can offer actions the server refuses | low | S | yes | 0.8.4 (#510: members list; team member lists open) |
| RG-41 | same | The members list has no search | low | S | yes | 0.9.2 (not done for 0.9.0) |
| RG-45 | same | Refusal screens do not link to "Why not?" | low | S | no | 0.9.2 (not done for 0.9.0) |
| FR-44 | ui/final-run-089 (SW-3) | Safari shows no PDF in the report preview, only a note above the frame: serve the PDF from an address of its own | medium | M | yes | 0.9.0 (#861) |
| FR-47 | ui/final-run-089 | A failed panel's opened error details lie over the panel's own error text | medium | S | yes | 0.9.2 (not done for 0.9.0) |
| FR-88 | same | Phones: layout shift on the About page for a viewer, 0.132 once on Windows (the release notes are taller than their placeholder); fixed in #805 | low | S | no | 0.9.0 (#805) |
| FR-92 | same | A saved exploration that takes over a second to replay still moves the graph when it reopens | low | S | yes | 0.9.2 (not done for 0.9.0) |
| FR-97 | same | No German picture of the plugin page's tab row between 768 and 960 px, where it may wrap: add pictures, and a fix if it wraps badly | low | S | no | 0.9.2 (not done for 0.9.0) |
| PIC-1 | README pictures, 2026-12-22 | The graph's legend shows two size rules once PageRank sizes the nodes | low | S | yes | 0.9.0 (#915) |
| PIC-2 | same | Passkeys in a narrow card: the two dates stand without their column names (created, last used) | low | S | yes | 0.9.0 (#915) |
| PIC-3 | same | Phones: the server's sign-in and AI provider tables scroll sideways; with M-4 | low | M | yes | 0.9.2 (not done for 0.9.0) |
| PIC-4 | same | Other limits set in steps of 1024 are still written in steps of 1000 (update package, plugin memory) | low | S | yes | 0.9.2 (not done for 0.9.0) |
| PIC-5 | same | Lists still empty in the guard seed: group mappings, directory sync, invitations, AI providers of an organization; fill them as in `ui/e2e/support/filled-lists.ts` | low | M | yes | 0.9.2 (not done for 0.9.0) |
| PIC-6 | same | German: the three buttons in the side panel of a data source take two lines | low | S | yes | 0.9.0 (#884) |
| PIC-7 | same | The rule `action-cut` looks at boxes that scroll sideways from 768 px up; not yet at an action cut by `overflow: hidden` or `clip`, nor at phones (after PIC-3) | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 914-3 | review of #914 | A panel with an alert badge, a note or a library mark always keeps room for its hidden actions: its title is cut earlier and the badge stands away from the edge | low | S | yes | 0.9.2 |
| 914-4 | same | In browsers without `field-sizing` the share link shows in two rows and scrolls | low | S | yes | 0.9.2 |
| 914-6 | same | Bar gauge: the room for a value is measured with proportional digits, about 11 % too wide, so values turn small a little early and bars are a little short (`ui/src/panels/measure.ts`, `tabularWidth`) | low | S | yes | 0.9.2 |
| 914-7 | same | Phones: at 360 px the tip of a calendar digit shows above the time picker's apply row | low | S | yes | 0.9.2 |
| 914-8 | same | Bar gauge, horizontal, LCD style: #914 changed only the basic style; by the code, in a narrow panel the value's column does not shrink, so the cells can lose their room and a wide value can still be cut | low | S | no | 0.9.2 |
| 915-1 | review of #915 | Graph legend: "Size by number of edges" stays when the only nodes with that size are hidden or filtered out (`optionsSizeApplies`) | low | S | yes | 0.9.2 |
| 915-2 | same | Graph legend: groups are sized by their number of members, but with groups alone the legend names the panel's size | low | S | yes | 0.9.2 |
| 915-3 | same | Graph legend: with one label and a rule that sizes every node, the label's entry goes too, and with it the switch that hides the label | low | S | yes | 0.9.2 |
| 915-5 | same | Graph legend: with two size rules one after the other (PageRank, then betweenness) both are listed, although one can cover the other | low | S | no | 0.9.2 |
| 919-6 | review of #919 | Graphs drawn as a hierarchy: when all nodes have one size, the order of the rows decides which of them show their name, so the root can stay without one (as in 0.8.9); the upper levels should win | medium | S | yes | 0.9.2 |

## Bug hunt

Open findings of the bug hunt before 0.9.2 on 2027-01-02, one row per package; every id and its state stand in `ui/bughunt-092.md`. The counts of the summary above do not include these rows.

| Id | Source | What | Sev. | Release |
|---|---|---|---|---|
| BH-G1 | ui/bughunt-092, package G1 | Shell, connection, session: 14 open findings (4 high, 10 medium, 0 low) | high | 0.9.2 |
| BH-G2 | ui/bughunt-092, package G2 | Kit parts and time: 10 open findings (0 high, 6 medium, 4 low) | medium | 0.9.2 |
| BH-G4 | ui/bughunt-092, package G4 | Dashboard lists, import, sharing: 13 open findings (1 high, 6 medium, 6 low) | high | 0.9.2 |
| BH-G5 | ui/bughunt-092, package G5 | Alert rules, silences, history: 22 open findings (5 high, 13 medium, 4 low) | high | 0.9.2 |
| BH-G6 | ui/bughunt-092, package G6 | Contact points, policies, reports: 11 open findings (3 high, 7 medium, 1 low) | high | 0.9.2 |
| BH-G7 | ui/bughunt-092, package G7 | Administration and account: 24 open findings (6 high, 11 medium, 7 low) | high | 0.9.2 |
| BH-G8 | ui/bughunt-092, package G8 | Explore, analyses, patterns, AI: 18 open findings (2 high, 12 medium, 4 low) | high | 0.9.2 |
| BH-G11 | ui/bughunt-092, package G11 | Panel drawing: 14 open findings (5 high, 5 medium, 4 low) | high | 0.9.2 |
| BH-G12 | ui/bughunt-092, package G12 | Scroll boxes, last: 1 open finding (medium) | medium | 0.9.2 |

## Server and data sources

| Id | Source | What | Sev. | Effort | Checked | Release |
|---|---|---|---|---|---|---|
| F4 | import/grafana-import | PDF reports print a text panel's Markdown as raw characters | medium | M | yes | 0.9.0 (#861) |
| GI-37 | same | An invalid value of an unused variable may still fail a query | medium | M | no | 0.9.2 (not done for 0.9.0) |
| GI-39 | same | Series name templates apply only to time series panels | low | M | yes | 0.9.2 (not done for 0.9.0) |
| GI-15 | same | Loki and Tempo object-form variable queries are skipped on import | low | M | yes | 0.9.2 (not done for 0.9.0) |
| R671-N1 | review of #669-671 | Report pie threshold colours ignore the percent default range the UI uses | low | S | yes | 0.9.2 (not done for 0.9.0) |
| R671-N2 | same | A report table may overrun a tiny card | low | S | yes | 0.9.2 (not done for 0.9.0) |
| R671-B4 | same | Pie slice colour order PDF against UI never confirmed | low | S | no | 0.9.2 (not done for 0.9.0) |
| R672-F8 | review of #672 | Grafana pie sort mapping not checked against a real export | low | S | no | 0.9.2 (not done for 0.9.0) |
| TG-6 | tigergraph/parity | Owner question: communities above the browser limit are not computed inside TigerGraph (approved 2026-12-06 as a follow-up, not built) | medium | M | yes | owner question |
| API-pw | docs/api/settings-dashboards | `/api/admin/network/proxy-password` is documented to work until 0.9 and still exists: remove it or change the text | low | S | yes | 0.9.0 (#915) |
| L-2 | logic check before 0.9.0 | An update can begin while the secrets key is missing: the new version stops at its first start and Kalzit returns to the one before. Check the key before the update begins | low | S | yes | 0.9.2 |
| L-3 | same | `kalzit db copy` stops at a leftover sign-in test whose secrets key is lost, although the start and the key rotation ignore it; leave it out like a lost invitation link | low | S | yes | 0.9.2 |

## Tests and CI

| Id | Source | What | Sev. | Effort | Checked | Release |
|---|---|---|---|---|---|---|
| TR-3 | test audit 0.8.9 (PR #756) | Performance budgets do not run when any other browser test fails | high | S | yes | 0.8.9 (#766) |
| TP-1 | same | Windows server tests spend most of their time compiling and linking; measured again: more of it went into a slow disk. Fixed: two jobs, and the tests' databases on the fast disk | high | M | yes | 0.9.0 (#821, #903) |
| TP-2 | same | Visual comparison makes the Linux e2e job the end of every gate | high | M | no | 0.9.0 (#821) |
| TF-1 | same | The gate runs the page guards for only 4 to 5 pages | high | M | no | 0.9.2 (not done for 0.9.0) |
| TF-2 | same, #661 | Geometry guards run almost only in English | high | M | no | 0.9.2 (not done for 0.9.0) |
| TF-3 | same | New glitch findings do not fail a run and are not read | high | M | no | 0.9.2 (not done for 0.9.0) |
| G9/G11 | sweep-088/plan | Upgrades from old databases and large backup and copy round trips are never tested (settled by `server/tests/upgrades.rs` and `server/tests/round_trips.rs`; the upgrade of a large database is open) | high | L | yes | 0.9.0 (#842, #865), a large database open |
| G12 | same | No API fuzzing and no full authorisation matrix (role, organisation, public link); only the generic route access test | high | L | yes | 0.9.0 (#864 and the fuzzing after it) |
| TR-4 | test audit | Full server tests stop at the first failed binary | medium | S | yes | 0.8.9 (#766) |
| TR-5 | same | The warehouse nightly is green and tests nothing | medium | S | no | 0.9.2 (not done for 0.9.0) |
| TR-6 | same | The full run's PostgreSQL job leaves out ten test files | medium | S | no | 0.8.9 (#766) |
| TR-7 | same, flaky.log | "The page did not hold still" on Windows, cause unknown | medium | M | no | 0.9.2 (not done for 0.9.0) |
| TR-9 | same, flaky.log | Server tests compare with real time and fail under load | medium | M | no | 0.9.2 (not done for 0.9.0) |
| TR-10 | same, flaky.log | Time budgets inside UI unit tests fail under load | medium | M | no | 0.9.2 (not done for 0.9.0) |
| TR-11 | same | Fixed waits and absence checks that pass on an unloaded page | medium | M | no | 0.9.2 (not done for 0.9.0) |
| TR-12 | same, PG-4 | End-to-end workers share one server and its data | medium | L | partly | 0.9.2 (not done for 0.9.0) |
| TP-3 | test audit | The same e2e binary is built in several jobs | medium | M | no | 0.9.2 (not done for 0.9.0) |
| TP-4 | same | GitHub cache over its limit, Windows cache evicted | medium | S | no | 0.9.0 (#821) |
| TP-5 | same | Data source jobs compile every server test to run a few | medium | S | no | 0.9.2 (not done for 0.9.0) |
| TP-6 | same | GitHub runs server test binaries one after the other (no nextest): measured, saves about 2 min of 10, not built | medium | S | yes | measured, not built |
| TP-7 | same | Six page guards visit the same pages one after the other | medium | L | no | 0.9.2 (not done for 0.9.0) |
| TP-8 | same | The language walk is one long test per language | medium | S | no | 0.9.2 (not done for 0.9.0) |
| TP-9 | same | All UI tests run twice for the clock change | medium | S | no | 0.9.2 (not done for 0.9.0) |
| TP-10 | same | The full run's browser tests are not sharded | medium | M | no | 0.9.2 (not done for 0.9.0) |
| A-5 | same | No workflow for the full sweep in both languages | medium | S | no | 0.8.9 (#761) |
| TF-4 | same | A named state that fails to open at one width is swallowed; menus dropped silently | medium | S | no | 0.9.2 (not done for 0.9.0) |
| TF-5 | same | No guard opens pages as viewer, editor or organisation admin | medium | M | no | 0.8.9 (#761: viewer and editor in the sweep by hand); no guard in the gate |
| TF-6 | same | No page is checked while loading, empty, refused or failing | medium | M | no | 0.8.9 (#761: in the sweep by hand); no guard in the gate |
| TF-7 | same | No generic test for a member whose role is too weak | medium | M | no | 0.9.0 (#864) |
| TF-9 | same | No test reads the text on the page (plurals, keys, formats) | medium | M | no | 0.8.9 (#761: text rules in the sweep by hand); no guard in the gate |
| TF-10 | same | No checks that a page does not contradict itself | medium | M | no | 0.9.2 (not done for 0.9.0) |
| TF-11 | same | New baseline pictures need nobody's look | medium | S | no | 0.9.2 (not done for 0.9.0) |
| TF-12 | same | Long known lists for phones and focus rings; set a target per release | medium | M | no | 0.9.2 (not done for 0.9.0) |
| G1/4/5/6 | sweep-088/plan | No gating UI crawler for states, covered controls, keyboard exploration | medium | L | yes | 0.9.2 (not done for 0.9.0) |
| G2 | same, TF-14 | Visual and contrast checks cover light and dark, not the other themes | medium | M | yes | 0.9.2 (not done for 0.9.0) |
| G7/G13 | same | No per-route timing, memory growth or soak tests | medium | L | partly | 0.9.2 (not done for 0.9.0) |
| G8/G10 | same | No server load, query count, slow statement or concurrency tests | medium | L | partly | 0.9.2 (not done for 0.9.0) |
| VB-1 | owner 2026-12-15, UI glitch gate | Visual baselines for opened menus, panes and dialogs and for focus, hover, error, empty and long-name states exist for a few states only | medium | L | yes | 0.9.2 (not done for 0.9.0) |
| #661 | GitHub issue | Rest of the browser sweep: viewer and editor walks, and Firefox and WebKit as far as the 0.8.9 check leaves them; `test/ui-sweep-089` builds part | medium | M | partly | 0.9.2 (not done for 0.9.0) |
| QS-1 | ui-testkit and ui-pass files | Bring statuses up to date: rows fixed on main still say "not fixed" (UT-2, UT-15 and UT-16 among them) | low | S | partly | 0.9.0 (#914) |
| TG-3 | ui/test-gaps | No visual baselines at 900 and 1500 px; the content-uses-width rule is open | medium | M | yes | 0.9.2 |
| TG-4 | same | No rule that a setting's control stays beside its text | medium | S | yes | 0.9.2 |
| TG-7 | same | The open-findings script is not part of the gate | medium | S | yes | 0.9.2 (not done for 0.9.0) |
| 745-F6 | review of #745 | The rerun log names the first run's failed tests even when others fail | medium | S | yes | 0.9.2 (not done for 0.9.0) |
| 752-7 | review of #752 | `final-run-089.md` still marks fixed rows "open" | medium | S | yes | 0.8.9 (#769) |
| PG-3 | process/gaps | No cache warming and no test selection by changed path | medium | M | no | 0.9.2 (not done for 0.9.0) |
| PG-8 | same | No performance budgets per data source | medium | M | partly | 0.9.2 (not done for 0.9.0) |
| FL-1 | flaky.log | Excel export test failed once, likely shared spool files | low | S | no | 0.9.2 (not done for 0.9.0) |
| FL-2 | flaky.log | `merge.sh` can block a tree for good over a GitHub outage | low | S | no | 0.9.2 (not done for 0.9.0) |
| 745-F4 | review of #745 | MongoDB readiness probe has no timeout | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 745-F1 | same | CI home depends on `HOME` | low | S | yes | 0.9.2 (not done for 0.9.0) |
| TP-11 | test audit | The report takeover test waits for the real scheduler | low | M | no | 0.9.2 (not done for 0.9.0) |
| TP-12 | same | Guards wait up to 2 s for a quiet network at each measurement | low | M | no | 0.9.2 (not done for 0.9.0) |
| TP-13 | same, flaky.log | UI tests with real waits (sidebar animation among them) | low | S | no | 0.9.2 (not done for 0.9.0) |
| TP-14 | same | "Free disk space" runs in every Linux job | low | S | no | 0.9.2 (not done for 0.9.0) |
| TP-15 | same | Many CI runs of superseded pushes | low | S | no | 0.9.2 (not done for 0.9.0) |
| TR-13 | same | Failed runs often lose the test's name | low | S | no | 0.9.2 (not done for 0.9.0) |
| TR-15 | same | GitHub outages and lost runners fail runs | low | S | no | 0.9.2 (not done for 0.9.0) |
| DS-31 | tests/datasources-09.md | The TigerGraph nightly failed on 8 and 18 December. Both times GitHub reported that the runner lost communication with the server, 53 minutes after the start; no test failed. The logs are gone, so whether the image starved the runner of memory is open. All 12 runs since then passed | low | S | yes | watch; at the next loss, log memory and disk during the setup |
| TR-16 | same as TR-15 | Ignored server tests that run nowhere | low | S | no | 0.9.2 (not done for 0.9.0) |
| TR-17 | same | The route access test would pass if routes vanished | low | S | no | 0.9.0 (#864) |
| TF-13 | same | Firefox and WebKit run only the editor test | low | M | no | 0.9.2 (not done for 0.9.0) |
| TF-15 | same | No table of security rules and their tests | low | S | no | 0.9.2 (not done for 0.9.0) |
| VCI-1 | ci/vitest-cold-imports, flaky.log | First import of the graph code takes seconds in a fresh worker | low | M | yes | 0.9.2 |
| G14 | sweep-088/plan | Windows paths, key sources, service restart, offline mode barely tested | low | M | no | 0.9.2 (not done for 0.9.0) |
| TG-5 | ui/test-gaps | No rule that controls in a card line up | low | S | yes | 0.9.2 (not done for 0.9.0) |
| TG-8 | same | Settings frame and rows are not in the kit gallery guard | low | L | no | 0.9.2 (kit) |
| R681-T1 | review of #681 | No test for a test run without a mail server | low | S | yes | 0.9.2 (not done for 0.9.0) |
| R672-F7 | review of #672 | No browser test of free colours on XY and map panels | low | S | yes | 0.9.2 (not done for 0.9.0) |
| 754-R2 | review of #754 | No test for the 12-hour clock of the browser layout | low | S | yes | 0.8.9 (#767) |
| 751-R1 | review of #751 | Confirm dialog fit is checked only by reading CSS | low | S | no | 0.9.2 (not done for 0.9.0) |
| VIS-1 | visual/masks | Sidebar masked on one visual screen | low | M | yes | 0.9.2 (not done for 0.9.0) |
| RO-2 | ui/resize-observer | Two unit tests for element sizes missing | low | S | yes | 0.9.0 (#918) |
| 746-1 | review of #746 | About 17 screenshots no longer referenced | low | S | yes | 0.9.2 (not done for 0.9.0) |
| PG-1 | process/gaps | No written limit on PR size | low | S | yes | 0.9.2 (not done for 0.9.0) |
| PG-2 | same | No server-side feature flag registry | low | M | yes | 0.9.2 (not done for 0.9.0) |
| PG-5 | same | No rule that boards carry a route and privacy table | low | S | yes | 0.9.2 (not done for 0.9.0) |

## Dependencies

Open Dependabot PRs; their CI state was not checked here.

| Id | What | Sev. | Effort | Release |
|---|---|---|---|---|
| #736 | npm minor group, 13 updates (closed, now #901) | medium | S | 0.9.2 (not done for 0.9.0) |
| #676 | cargo minor group, 17 updates (closed, now #854) | medium | S | 0.9.2 (not done for 0.9.0) |
| #674 | taiki-e/install-action 2.91.0 | low | S | 0.9.0 (#900) |
| #633 | jsdom 31 | low | S | 0.9.2 (not done for 0.9.0) |
| #632 | @babel/core 8 (major) | low | M | 0.9.2 (not done for 0.9.0) |
| #630 | serde-saphyr 3 (major) | low | M | 0.9.2 (not done for 0.9.0) |
| #629 | lopdf 0.48 | low | S | 0.9.2 (not done for 0.9.0) |
| #628 | rust_xlsxwriter 0.105 | low | S | 0.9.2 (not done for 0.9.0) |
| #627 | windows crate 0.101 | low | M | 0.9.2 (not done for 0.9.0) |
| #558 | actions/setup-node 7.2.0 | low | S | 0.9.2 (not done for 0.9.0) |
| #465 | sigstore/cosign-installer 4.1.4 | low | S | 0.9.2 (not done for 0.9.0) |

## Not in 0.9 without an owner word

These read as new functions, so they are not counted: TigerGraph gaps TG-4, TG-5, TG-7, TG-8 and
TG-11 (`tigergraph/parity.md`: open in Explore, saved explorations, more algorithms inside
TigerGraph, step push-down, templates from GSQL), more panel options on Grafana import (GI-21),
self-service e-mail change (moved to 0.10; profile pictures came back into 0.9.2 with
`Together092.dc.html` on 2026-12-31). TG-6 is listed above as an owner question.

Oracle's `BINARY_FLOAT`, `BINARY_DOUBLE`, `INTERVAL` and `ROWID` columns: the driver (`oracle-rs`
0.1.7, its newest release) does not decode them, so Kalzit refuses such a query and names the
conversion to write. Reading them directly needs a change in the driver, either offered to its
project, which is public and needs an owner word, or kept in a fork pinned by commit, as with sqlx.
The change itself is small: decoding four types and reading a ROWID with its right length. The
fork then has to be merged with every release of the driver, checked against the Oracle tests each
time, and watched for security notices.

## Suggested order of small PRs

### 0.9.0

1. Bring the remaining statuses up to date (QS-1); `final-run-089.md` is done (752-7).
2. Phone dashboards first: list and one filter row (M-7), then the "Filter" button and sheet
   (M-12) with the edit bar (M-13), then M-8 to M-11 and M-23 (M-23 may wait for the panel
   editor's kit move).
3. Test runs one can trust: TR-3, TR-4, TR-6, TR-13, TR-5.
4. Data source tests (`tests/datasources-09.md`), with PG-8 and FL-1. Before any change to the
   data sources.
5. Faster CI, so the rest is cheap: TP-1 first step, TP-4, TP-5, then TP-2 with TP-3.
6. Dependency updates, one PR per group, majors alone (#736, #676 first).
7. Server speed: PERF-T1; PERF-C1; PERF-H1, H2, C2; PERF-J1, Z1.
8. UI speed: PERF-U1, U2, U3 in one area; PERF-U4; FR-93 with RO-1.
9. UI bugs area by area: dashboards and panel editor, auth pages, reports, Start and shell, graph.
10. The other phone rows (KL-tap, KL-tiny) and focus rings (KL-focus).
11. Wider guards: TF-1 to TF-12, VB-1, #661, the sweep gaps G1 to G13.
12. Server rows, texts, rights rows.

### 0.9.2

What 0.9.0 left open that people can see comes first, each with the kit PR of its area where one
rebuilds the same part:

1. Phones: M-4 (usage and alert history), PIC-3, M-8, M-10, M-11, M-14, M-18, M-25, KL-tiny, KL-tap,
   914-7. UI-12 needs a design decision.
2. Import and reports: GI-37 first (with a review of its own), then GI-39, GI-15, R671-N1, R671-N2.
3. Panels and Explore: FR-47, FR-92, PANEL-47, KL-wrap, UI-20, 918-1, 914-3, 914-4, 914-6, 914-8, names
   in hierarchies (919-6), the legend of graphs (915-1, 915-2, 915-3, 915-5) and dates on time axes (UW-D1a, UW-D1b, UW-D1c). #680 waits
   for the owner's decision.
4. Very wide screens: UW-D3, UW-D4, UW-A3, UW-S2, UW-S3, UW-E2.
5. Pages that move and cut focus rings: SEN-7 (members, organisation breadcrumb), UI-13.
6. Words and type: D-31, DE-09/10/11/19, 747-3, 754-5, 754-10, PIC-4, 917-2, 917-3.

Then the kit and the rest:

7. Areas a feature will change first: K-1 (panel editor), K-2 (auth pages), K-3 (reports), K-4
   (Start and shell).
8. K-5 to K-14, one area per PR, each with its rows marked "0.9.2 (kit)".
9. K-15 last: both baselines gone.
10. The other rows marked "0.9.2 (not done for 0.9.0)", the open part of PERF-T1,
    L-2 and L-3: tests, CI and process, dependencies, and what is only to be checked.

Next to these:

- The new Start by its build plan above; its first steps need no kit PR and start at once. It is
  finished before step 9.
- Ask: board `Ask091.dc.html`, approved 2026-12-30; built only from the kit. It replaces the
  rest of K-11 on the Ask page.
- The design pass: its findings are built with the kit PR of their area.
- One CSV per report (#677), after K-3.
- Chart picker, after K-1; sign-in freedom, after K-2. Both boards are approved.
- Full width: the three PRs of its board, after #1002.
- Faster to the touch, and the bug hunt: measured and searched on GitHub's runners; what they find is
  fixed in small PRs.
- Working together: 15 PRs, order in frame 20 of its board.
- Cross-filtering: 11 PRs, order in frame 14 of its board.

### 0.9.3

1. The drawing panel (board `DrawPanel093.dc.html`, approved 2026-12-31): PRs 1 to 11 and 15 behind
   `draw_panel`, order in frame 16 of its board; PR 1 comes first. Nothing else is planned.

### 0.9.4

1. The drawing panel, second part: drawings in reports (PR 12), import of draw.io and Excalidraw
   files (PR 13), drawing together (PR 14).
