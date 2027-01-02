# How fast the UI answers

Measured on 2026-12-31 for 0.9.2, on the UI kit's branch (`ux/kit-all-2`, feebb6ac0). The question:
where does the UI feel slow, and why. Nothing in the product was changed for it. What
[sources-and-timeouts.md](sources-and-timeouts.md) (queries, queues, caches),
[compressing-answers.md](compressing-answers.md) and
[graph-drawing-090.md](graph-drawing-090.md) already cover is not repeated here.

In short: clicks answer at once. Menus, selects, tabs and small dialogs stand within
one or two frames, and nearly every page change shows something after 15 to 25 ms. What feels
slow is what comes after the first answer: waits the UI puts in itself (React holding back code
loaded for the first time, a session check in front of the data, the sign-in light, a pause before a
search), pages made of many small files on a connection with latency, and three places
that draw far more than changed (alert rules, a dashboard's refresh, its first drawing).

## How it was measured

- A release build of the server with the UI's production build in it, SQLite, on GitHub's `ubuntu-latest`; Chromium from Playwright. Each part ran on a
  runner of its own.
- Data: 300 dashboards, 150 alert rules, 200 people, 200 saved analyses, 60 data sources, a dashboard with
  20 panels (10 time series, 4 numbers, 2 bar charts, gauge, bar gauge, pie, table), a table
  with 10,000 rows (1,000 to a page). The queries themselves answer in a few milliseconds, so the
  numbers are the UI's and Kalzit's own, not a database's.
- Five profiles: 1280 px and 390 px wide, each at full speed (`1x`) and with the processor slowed down
  four times (`4x`), and 1280 px with 40 ms of latency per request (`net`), a server that is
  not in the same building.
- Every number is `median / 95th percentile` in milliseconds, from the click or key to the frame in
  which the result stands and nothing changes any more ("final"). The number of samples is in the
  tables; under 20 samples the 95th percentile is the slowest one.
- **Cold**: the first visit after loading the app, code not in the memory of the page. **Hovered**: the
  same, the pointer rested on the link for 600 ms before. **Warm**: visited before.

Run 52989400531 (28 jobs: pages, overlays, dashboard and explore in five profiles each, the census, the guard on six
runners, format and types; all passed, no step left out). The runners are not equally fast: between two complete runs the same
number differed by up to 1.6 times, and a column of one table can come from a slower machine than the next. Compare cases
within a column, and take the size of a number, not its last digit. To repeat it:

```sh
cd ui && npm run build && cargo build --release --manifest-path ../server/Cargo.toml
SNAPPY_PROFILE=1280-4x npm run bench:snappy -- pages.snappy.ts
node e2e/snappy/report.mjs e2e/.output/snappy
```

`SNAPPY_PROFILE` is `<width>-<slowdown>x`, with `-net` for the latency; `SNAPPY_ONLY="Alerting|Refresh"` runs only the steps whose name matches;
the parts are `pages`, `overlays`, `dashboard`, `explore`, `census` (what React draws) and `guard`.
The census needs a second build of the UI, with React's profiling: `npx vite build -c e2e/snappy/vite.config.ts`. It is slower, so
no time in the tables below comes from it.

## Limits proposed

| What | Limit at 1x | Limit at 4x | Today |
|---|---|---|---|
| First visible answer to a click, a tap or a key | 50 ms | 100 ms | kept at 1x; at 4x not for refresh and range (SN-7) |
| Menu, select, tab, dialog, drawer open, visited before | 50 ms | 100 ms | over: panel editor; at 4x also the share dialog, data source details and, just, a panel's menu |
| The same for the first time | 100 ms | 200 ms | share dialog and panel editor over (SN-1) |
| Page change, code loaded | 100 ms | 400 ms | alert rules and the 20 panels over |
| Page change, first visit | 200 ms | 800 ms | Alerting, Explore, Saved analyses, Account, the 20 panels over |
| Page change with 40 ms latency, code loaded | 100 ms | | the 20 panels, Alerting, Administration, Account over; five lists just over (101 to 109) |
| Result of a search after the last key | 200 ms | 300 ms | dashboards and saved analyses over (SN-8) |
| A task that holds the page | 50 ms | 200 ms | alert rules, 20 panels, panel editor over |
| A busy mark | shows after 200 ms, or not at all | | not kept (SN-9) |

They are goals. What the guard can hold on a shared runner is wider, see [the guard](#the-guard).

## Findings

Sorted by what a person notices most. "Gain" is an estimate from the measured parts, not a
measurement; each fix has to be measured again. Sizes: S up to a day, M a few days, L more. "Owner"
marks a change of approved look or behaviour.

| Id | What a person notices | Measured | Gain (estimate) | Size | Risk | Owner |
|---|---|---|---|---|---|---|
| SN-1 | The panel editor, the share dialog and other parts take a third of a second and more the first time | editor 696 ms, again 101; share dialog 341, again 31 | about 300 ms for the dialog, 250 to 550 for the editor | M | low | no |
| SN-2 | Every page change, sort, filter and range waits for a session check before it asks for its data | about 17 ms without latency, 45 to 50 at 40 ms | one round trip on every navigation | M | medium | yes |
| SN-3 | The alert rules open slowly and freeze the page | warm 180 ms, at 4x 568; one task of 147 / 427 | a half to two thirds | S, then M | low | no |
| SN-4 | The first visit to a page takes long over a network, Explore most | Explore 1,731 ms, Account 1,239, Alerting 888 at 40 ms latency | 300 to 1,000 ms at 40 ms latency | M | medium | no |
| SN-5 | After a correct password the app waits half a second | 690 ms until Start stands, about 490 of them the animation | 150 to 400 ms | S | low | yes |
| SN-6 | A dashboard with 20 panels opens in steps | warm 268 ms, cold 576; at 4x 942 and 1,535 | about a quarter | M | medium | no |
| SN-7 | Refresh and a new time range make a weak computer stutter | first answer to Refresh at 4x 130 ms, all drawn 471; range 516 | 50 to 150 ms at 4x | S | low | no |
| SN-8 | The list follows a search only after a visible pause | dashboards 278 ms after the last key, 362 with latency | 100 to 150 ms | S | low | no |
| SN-9 | Things flash and jump: grey boxes for a moment, content that moves | panel skeletons for about 100 ms on a dashboard seen before, the Explore result for 16 ms on every run; shifts up to 0.26 | calmer, not faster | M | low | yes |
| SN-10 | On a weak computer one click draws everything around it | a panel's menu 103 ms at 4x, source details 111, cards or list 112 | a half | M | low | no |
| SN-11 | A switch in the settings follows only when the server has answered | 16 ms, 104 with latency | to one frame | S | low | no |
| SN-12 | A chosen sort order shows late in its own field | 53 ms, 86 with latency, 144 at 4x | to one frame | S | low | no |
| SN-13 | Many small measurements of the layout while a page is built | in the census: Alerting 52 ms, panel editor 33, Data sources 24, dashboard 22 and 75 | 10 to 30 ms, three to four times that at 4x | M | medium | no |
| SN-14 | The last parts of Start come late when many people sign in | 4 audit requests one after another, 235 ms at 40 ms latency | up to three round trips | S | low | no |

Fixed so far:

| Id | State |
|---|---|
| SN-1 | fixed in #1067 (`fix/snappy-loading`): share dialog the first time 342 to 66 ms, panel editor 411 to 237; at 4x 447 to 218, the editor unchanged (831, 841: building it, not loading it) |
| SN-2 | fixed in #1067: no check for a change of search parameters; on a page change the check, the permissions and the data run side by side (search with latency 255 to 210 ms, time range 357 to 314). Asked for ahead on Start, a dashboard, Explore, Alerting and Reports; not on the lists of dashboards, saved analyses and data sources and the administration, whose requests depend on the page's own state. No measurable change for pages seen before |
| SN-3 | parts 1 and 2 fixed in #1067 (e18d03850): alert rules warm 133 to 76 ms, at 4x 698 to 353; longest task 117 to 58, at 4x 667 to 314. Part 3 (rows in view first) not fixed: decided with the third pull request |
| SN-5 | fixed in #1067: Start stands after 610 ms instead of 688, at 4x 847 instead of 993, with latency 736 instead of 1,208 |
| SN-7 | fixed in #1067 (e18d03850): components drawn on Refresh 3,263 to 1,205, on a new time range 2,934 to 1,317; at 4x 610 to 532 ms and 666 to 608, at 1x no measurable change |
| SN-8 | fixed in #1067 (e18d03850): 150 ms everywhere; dashboards 278 to 174 ms after the last key, saved analyses 277 to 172 |
| SN-9 | partly fixed in #1067: placeholders wait 200 ms; Explore keeps its result (layout shift 0.16 to 0). Not fixed: the shift when the panel editor opens (0.19) and on the first visit to the saved analyses (0.26, not measured again) |

### SN-1 Code that loads for the first time is held back by React

`ui/src/components/LazyPiece.tsx:52-70` (`pieceSource`, 51 uses) and `:150-205`. The first mount of a
piece suspends. When React has shown a fallback it holds the content back until 300 ms have passed
(`FALLBACK_THROTTLE_MS`), however fast the code came. The comment in the file knows this, but only a
piece loaded before (`loaded`) gets around it, and few are.

- Share dialog (`DashboardPage.tsx:202`, drawn at `:3337`): its code is there after 28 ms and shows at
  341 ms. With 40 ms of latency the code takes until 182 ms and the dialog shows at the same time: the wait is React's, not the network's.
- Panel editor: all code is there after about 156 ms, and the editor is complete at 696 ms when two such waits
  follow one another, at 406 when the pieces arrive together (with latency, of all things). `PanelEditor.tsx:382` starts
  the interplay group's import when the editor mounts, which is too late to be there for the first drawing; the query
  editor (`CodeEditor.tsx`, `LazyCodeMirrorEditor`) is another one.
- Saved analyses, cold: 337 ms at 1280 px and 72 at 390 px. The kind filter
  (`AnalysesPage.tsx:77`, drawn at `:367`) is such a piece; on a phone the filters wait behind a button.

Fix: (1) `LazyPiece` starts the import on the intent: a `preload` for hover, focus and pointer-down of the
button that opens it, and the pieces of a page in the browser's idle time after it stands. (2) The panel
editor's own pieces are imported together with its route, so all are there at its first drawing.
(3) A piece that is not there yet does not suspend but is mounted when its import arrives (state instead
of `lazy`), so the throttle never applies. (3) alone removes the wait for all 51 uses. Risk: more requests in
idle time; the bundle budget of the start page is not touched. The failure path (`retry`, stale build) must stay.

### SN-2 A session check in front of everything

`ui/src/app/baseRoutes.tsx:78-84` (`currentUser`, `staleTime: 0`) and `:280-303` (`beforeLoad` of the app route).
Every navigation asks `/api/me` and waits for it; only then does the new page mount and ask for its data. This is also so
when only the address's parameters change: sort and filter and search of the lists, the time range, the panel editor
(`DashboardPage.tsx:386-425`). Measured with 40 ms latency, a newly sorted list is asked for 81 ms after the click, 42 of them the check, and the first panel
query of a new time range leaves at 68 ms, against 19 for Refresh, which does not navigate. Without latency it is 48 against 31.

The check is deliberate: a revoked session or a changed role takes effect on the next page change. The server checks every
request on its own, so what would change is only when the UI notices, not what a person may read.

Fix, two parts: (a) no check when only the search parameters change; (b) on a page change the check runs beside the page's
own requests, and its answer still sends to the sign-in page or redraws the navigation. **Question for the
owner**: may a page's frame show for one round trip before a revoked session is sent to the sign-in page? With (a) alone the
answer is not needed for pages, and sort, filter, search and range already gain. A review for security has to see both.

### SN-3 The alert rules draw everything at once, twice

`ui/src/features/alerting/RuleList.tsx:201-210` draws all 151 rules, and draws each of them a second time when the page's other
queries (sources, contact points, silences: `RulesPage.tsx:55-65`) have answered, because every row is given all of the list's
properties (`{...props}`). Together 302 rows, 5,769 components, 163 ms in React (census), and a task of
147 ms, 427 at 4x. No other page change blocks as long, and the time grows with the number of rules.

- `useAlertTime` (`shared.tsx:153-167`) builds three date formats per call and is called in every row
  (`RuleList.tsx:256`) and again in every state (`:429`), where only a silenced rule needs it: 80 ms of the census.
  `lib/regionalFormat.ts:311` (`dateTimeFormat`) keeps none of them.
- The cut texts measure themselves (SN-13): 52 ms.
- The rest are the rows themselves.

Fix: (1) keep built formats by locale and options in `regionalFormat.ts`, which helps every table with dates; S, a quarter to a third
of the task. (2) Give a row only what it shows (its source's name, its silences), so the second drawing leaves out the rows that did not
change; S. (3) Draw the rows in view first and the rest after; M. Pages of 50, as the other lists have them, would do it too, but change
what the browser's own search on the page finds.

### SN-4 A first visit is many small files, and hovering fetches only some of them

A page's code is cut into many files, and the browser fetches six at a time from a server without HTTP/2. With 40 ms latency
that makes rounds of 40 ms. Files of a first visit until the page's data is asked for (the recorder keeps the first 60 requests, so the scripts of
Explore are more than counted):

| First visit, 40 ms latency | Stylesheets | Texts | Scripts | Last stylesheet | Last text | Last script counted |
|---|---|---|---|---|---|---|
| Explore | 33 | 19 | 6 or more | 312 ms | 445 ms | 525 ms |
| Account | 28 | 17 | 11 or more | 510 ms | 639 ms | |
| Dashboard with 20 panels | 24 | 8 | 26 or more | 266 ms | 314 ms | 551 ms |
| Data sources | 13 | 9 | 36 or more | 182 ms | 235 ms | 505 ms |
| Dashboards | 11 | 13 | 34 or more | 140 ms | 267 ms | 533 ms |
| Reports | 10 | 3 | 17 | 144 ms | 182 ms | 323 ms |

The page's own chunk starts only after its styles and texts, and its imports only after that: `ui/vite.config.ts:77-90` removes the preload of a
lazy chunk's scripts, so an import finds its own imports when it has arrived. The comment there names the cost and the reason (a warning in
WebKit). The page's data comes last: Reports' list is asked for at 339 ms, the contact points of Alerting at 719.

Hovering or focusing a link does load code (`ui/src/app/router.tsx`, `defaultPreload: "intent"`), and it helps: Dashboards
691 becomes 142. But it does not load

- the **data**: no route has a loader that asks for it, so every request still leaves after the click;
- the code behind a redirect or inside the page: Account still fetches 22 stylesheets and 23 texts after the click
  (1,019 ms), Explore 15 scripts (633), Administration its first section (548).

On a phone there is no hover, so every first visit is cold.

Fix: (1) load the code of the main areas in idle time after the first page stands (on a phone too, not with
the browser's data saver), the first sections of Account and Administration and Explore's inner pieces included; S to M, the largest gain. (2) Fewer files: one stylesheet per
area instead of one per component, and an area's texts in one file; M; the bundle budget lists catalogs one by one and has to follow. (3) Loaders that
put a page's first queries into the cache on intent, with a short `staleTime` (10 s), so that moving along the navigation does not send a request
each time; M. (4) Bring the preload of lazy scripts back as `import()` of the known list instead of `<link>`, which should not trigger WebKit's
warning; M, to be checked in WebKit. Risk: more traffic, and e2e specs that count on the order of requests.

### SN-5 Half a second of light after the sign-in

`ui/src/auth/LoginPage.tsx:195-204`: the sign-in is answered after 29 ms (49 with latency); then `Promise.all([pause(drawMs()),
playSignInLight()])` waits for the check (280 ms) and the light (480 ms), and only then does the app ask for its first data: the next
request leaves at 517 ms (550 with latency; 307 at 390 px, where only the check runs).

**Question for the owner** (the board Auth asks for this motion): (a) keep the motion and load Start's code and data
meanwhile, which changes nothing to see and saves the loading that follows, about 150 ms, more with latency; or (b) also
open the app as soon as the check stands (280 ms) and let the light run out over it. Recommended: (a) now.
Loading before the previous session's data is forgotten (`forgetAccountData`) must not happen: the order has to change with it.

### SN-6 Opening a dashboard with 20 panels

52 React commits, 168 ms in React (census), a longest task of 107 ms cold and 314 at 4x. The first content of a dashboard seen before
stands after about 70 ms at 1x. The parts:

- Every panel measures its own box while mounting (`panels/useElementSize.ts:146`), between other panels' writes, so
  the browser lays out the page again each time: 75 ms of the census; `useScrollStop.ts` another 22 ms.
- `PanelCard` is drawn 76 times for 20 panels, 56 of them with the same props, for a change of its own state (67 ms).
- Panels ask in a queue, five at a time (`queryQueue.ts:20`), which HTTP/1.1 needs; with latency this makes four rounds. The
  queue of 8 (`:26`) applies where it can be shared.
- A dashboard seen before still draws skeletons (SN-9).

Fix: measure all boxes of a frame in one pass (one shared `ResizeObserver` exists already; its first report can take the
place of the read on mount, or the grid hands down the size it knows); mount panels outside the window after those in it; keep the
last results of a dashboard for a short time and show them at once while they are asked again. Risk: the first is delicate, charts
must not start with a wrong width (the comment there names such a bug).

### SN-7 Each finished panel redraws the whole dashboard

`ui/src/features/dashboards/DashboardPage.tsx:1060-1073`: `useIsFetching` hands out a **count**, compared with 0
only afterwards. The count changes with every panel that finishes, and each time the dashboard's view is drawn: 17 times per refresh, 49 commits, 3,263
components of which 526 had the same props, 40 `PanelCard`s for 20 panels.

Fix: subscribe to "is anything loading" as a boolean, in the refresh button's own small component. S, nothing changes to see.
For the time range SN-2 (a) adds its part.

### SN-8 The pause before a search

`DashboardsPage.tsx:88` and `AnalysesPage.tsx:88` (`SEARCH_DELAY_MS = 250`), then the address changes, which asks
`/me` first (SN-2), then the list. The command palette waits 150 ms (`CommandPalette.tsx:28`) and has its result after
166 ms. Lists filtered in the browser (alert rules, data sources) follow within 27 ms.

Fix: 120 to 150 ms everywhere, one constant; with SN-2 (a) no check in between. The requests stay few: fast typing has under
120 ms between keys.

### SN-9 Flashes and jumps

A busy mark that shows for less than about 200 ms reads as a flicker. Medians at 1x:

| Where | Mark | Shown for |
|---|---|---|
| Dashboard, opened again | 20 panel skeletons (`PanelCard.tsx:1697`) | 97 ms (cold 88) |
| Refresh, time range | the panels' busy bar | 57 to 63 ms, with latency about 110 |
| Refresh | the turning icon | 141 to 190 ms |
| Explore, every run | the result is taken away for a skeleton (`ExplorePage.tsx:513`, a new query key without `placeholderData`) | 16 ms, with latency 49 to 82 |
| Explore, first visit | schema skeleton | 25 ms |
| Reports, first visit | list skeleton | 16 ms |
| Audit log, first visit | filter's busy mark | 58 ms |

Jumps (sum of the layout shifts between click and rest; unlike the web vital it counts those right after the click too, so a
wanted change of the page can be in it):

| Where | Shift | What moves |
|---|---|---|
| Saved analyses, first visit | 0.26 | the page and its table, when the filter arrives (SN-1) |
| Panel editor opens | 0.19 | the main area |
| Explore, 10,000 rows, each run | 0.16 | the result, its buttons and the preference row |
| Explore, first chart, 390 px | 0.16 | the rail above the result |
| Edit mode on | 0.13 | the canvas, when the toolbar changes |
| Ask panel, first visit | 0.11 | the context section |
| Data source details | 0.08 | the list |
| Alerting, first visit | 0.06 | the tabs |

Fix: a skeleton, bar or icon shows only after 200 ms and then for at least 300 (one hook, used by `Skeleton`, `PanelCard` and the icon);
Explore keeps the old result until the new one is there, as panels do on refresh; places for the filter, the tabs and the
context section are kept free. **Question for the owner**: for the first 200 ms a panel is then an empty card instead of
grey boxes, and the old result in Explore stays visible, with the button saying that a query runs.

### SN-10 One click draws everything around it

- A panel's menu in edit mode: opening it selects the panel (`DashboardGrid.tsx:386`), which draws all 20 `GridCard`s and
  `PanelCard`s, 487 components: at 4x 103 ms at 1280 px, 131 at 390. `GridCard` is a `memo`, but `edit` and
  `view` are new objects on each drawing. The menu also reads the layout twice (`PanelMenu.tsx:56-94`), 16 ms of the census.
- Data source details: opening 111, closing 115 ms at 4x: the list is drawn again with them.
- Cards or list of dashboards: 112 ms at 4x.
- A key in the search of the alert rules 89 ms, of the data sources 59 ms
  at 4x: the list is drawn in the same task as the letter.
- Members' tabs at 4x: 50 ms.

Fix: stable `edit` and `view` objects for the cards, and the selection as a plain property of the one card; the open source's
details in their own component; `useDeferredValue` for the filter text of the lists that are filtered in the browser (the
administration's lists already do this), so the letter shows at once.

### SN-11 Switches wait for the server

`ui/src/features/admin/components/Settings.tsx:122-165`: a change is queued, sent, and shows when the answer is there. "Settings apply instantly
with undo" is the rule; with latency it is 104 ms. Fix: show the new value at once (the mutation's
`variables`) and put it back with the reason when the server refuses; the refused case already has its text.

### SN-12 The sort field shows the old value until the page has navigated

`DashboardsPage.tsx:212,237`: the select's value comes from the address, which changes only after `/me`. SN-2 (a) removes the round trip; what remains at 4x is
the list being drawn in the same task (a transition for the list, the field at once).

### SN-13 Elements that measure themselves on mounting

`ui/src/components/useEllipsisTitle.ts:71-92` and `useScrollStop.ts:53-68` read an element's width right after it was
put in, each on its own, and are then called once more by the `ResizeObserver` they start. On a long list this is one read per
cut text. Fix: leave out the first read and let the observer's first report do it (it comes in the same frame, for all elements at once,
after the layout is done). Risk: a component that relies on the first value; the hint and the Tab stop would come one frame later.

### SN-14 Start reads the audit log page by page

`ui/src/shell/startData.ts:149-230`: the changes per day and the latest changes both read the log one page after another; the latest changes leave out
sign-ins in the browser and read up to three pages until enough other entries are found. In the measured first load four such requests
followed one another (773 to 1,008 ms at 40 ms latency), after two at the same time. The test signs in often, so a quiet installation has
fewer in a row; one where many people sign in every morning looks the same. Fix: let the server count per day and leave out sign-ins and sessions (a filter in
the audit route), one request each.

## Measurements

Median / 95th percentile in ms, click to final content. `-`: the action does not exist at that width.

### Page changes and first loads

| Action | Case | n | 1280-1x | 1280-4x | 390-1x | 390-4x | 1280-1x-net |
|---|---|---|---|---|---|---|---|
| Account | cold | 7 | 283 / 300 | 748 / 780 | 46 / 48 | 232 / 249 | 1,239 / 1,254 |
| Account | hovered | 7 | 258 / 271 | 652 / 685 | 26 / 27 | 120 / 135 | 1,019 / 1,037 |
| Account | warm | 16 | 54 / 59 | 188 / 286 | 20 / 23 | 114 / 123 | 133 / 138 |
| Admin: audit log | cold | 7 | 142 / 179 | 450 / 479 | 110 / 114 | 550 / 611 | 474 / 480 |
| Admin: audit log | hovered | 7 | 106 / 129 | 340 / 356 | 82 / 84 | 438 / 449 | 198 / 204 |
| Admin: audit log | warm | 16 | 66 / 73 | 186 / 209 | 55 / 61 | 262 / 294 | 109 / 122 |
| Admin: members | cold | 7 | 120 / 126 | 344 / 354 | 101 / 103 | 501 / 521 | 404 / 414 |
| Admin: members | hovered | 7 | 98 / 99 | 285 / 315 | 78 / 81 | 410 / 421 | 173 / 183 |
| Admin: members | warm | 16 | 63 / 67 | 214 / 233 | 49 / 51 | 233 / 392 | 102 / 121 |
| Admin: roles | cold | 7 | 48 / 51 | 147 / 170 | 49 / 50 | 190 / 195 | 255 / 262 |
| Admin: roles | hovered | 7 | 34 / 38 | 114 / 123 | 34 / 34 | 153 / 161 | 79 / 82 |
| Admin: roles | warm | 16 | 32 / 33 | 58 / 73 | 32 / 33 | 78 / 86 | 65 / 67 |
| Admin: teams | cold | 7 | 53 / 57 | 178 / 218 | 48 / 65 | 189 / 202 | 298 / 305 |
| Admin: teams | hovered | 7 | 41 / 43 | 136 / 138 | 33 / 33 | 144 / 154 | 120 / 125 |
| Admin: teams | warm | 16 | 26 / 28 | 84 / 100 | 32 / 33 | 81 / 93 | 62 / 64 |
| Administration | cold | 7 | 185 / 186 | 570 / 603 | 51 / 68 | 384 / 405 | 767 / 784 |
| Administration | hovered | 7 | 152 / 161 | 466 / 491 | 30 / 31 | 148 / 170 | 548 / 562 |
| Administration | warm | 16 | 76 / 84 | 252 / 287 | 34 / 37 | 205 / 213 | 157 / 172 |
| Alerting | cold | 7 | 350 / 358 | 1,167 / 1,238 | 166 / 218 | 832 / 910 | 888 / 911 |
| Alerting | hovered | 7 | 301 / 310 | 996 / 1,137 | 129 / 132 | 786 / 801 | 446 / 489 |
| Alerting | warm | 16 | 180 / 214 | 568 / 668 | 89 / 95 | 479 / 577 | 228 / 322 |
| Ask | cold | 7 | 122 / 123 | 334 / 366 | 89 / 90 | 402 / 471 | 444 / 458 |
| Ask | hovered | 7 | 72 / 75 | 216 / 225 | 59 / 70 | 321 / 338 | 172 / 188 |
| Ask | warm | 16 | 27 / 28 | 74 / 96 | 31 / 33 | 186 / 212 | 59 / 65 |
| Dashboard with 20 panels | cold | 7 | 576 / 658 | 1,535 / 1,695 | 408 / 430 | 2,137 / 2,199 | 1,383 / 1,434 |
| Dashboard with 20 panels | hovered | 7 | 403 / 418 | 1,290 / 1,332 | 318 / 328 | 1,852 / 1,874 | 734 / 737 |
| Dashboard with 20 panels | warm | 16 | 268 / 307 | 942 / 1,119 | 218 / 266 | 1,133 / 1,281 | 453 / 534 |
| Dashboards | cold | 7 | 195 / 219 | 529 / 563 | 141 / 151 | 622 / 664 | 691 / 704 |
| Dashboards | hovered | 7 | 80 / 83 | 298 / 311 | 65 / 68 | 357 / 371 | 142 / 155 |
| Dashboards | warm | 16 | 63 / 71 | 186 / 215 | 49 / 56 | 239 / 279 | 101 / 123 |
| Data sources | cold | 7 | 199 / 210 | 531 / 547 | 223 / 239 | 767 / 792 | 749 / 765 |
| Data sources | hovered | 7 | 109 / 114 | 344 / 356 | 85 / 87 | 474 / 684 | 213 / 217 |
| Data sources | warm | 16 | 69 / 71 | 217 / 244 | 60 / 64 | 323 / 352 | 109 / 119 |
| Explore | cold | 7 | 324 / 327 | 797 / 844 | 239 / 251 | 947 / 1,016 | 1,731 / 1,734 |
| Explore | hovered | 7 | 132 / 135 | 413 / 438 | 106 / 123 | 475 / 497 | 633 / 649 |
| Explore | warm | 16 | 50 / 52 | 164 / 170 | 47 / 50 | 274 / 292 | 83 / 89 |
| First load: Start | cold | 7 | 341 / 351 | 724 / 783 | 243 / 250 | 971 / 993 | 1,027 / 1,038 |
| First load: dashboard | cold | 7 | 839 / 870 | 2,072 / 2,219 | 606 / 616 | 2,784 / 2,831 | 2,408 / 2,476 |
| First load: sign-in page | cold | 7 | 218 / 226 | 458 / 480 | 156 / 165 | 594 / 618 | 725 / 738 |
| Reports | cold | 7 | 80 / 98 | 258 / 272 | 66 / 69 | 324 / 349 | 390 / 396 |
| Reports | hovered | 7 | 44 / 45 | 143 / 157 | 39 / 56 | 206 / 219 | 118 / 125 |
| Reports | warm | 16 | 32 / 35 | 112 / 138 | 33 / 35 | 193 / 201 | 66 / 68 |
| Saved analyses | cold | 7 | 337 / 338 | 404 / 411 | 72 / 87 | 348 / 364 | 456 / 460 |
| Saved analyses | hovered | 7 | 331 / 333 | 386 / 393 | 67 / 88 | 348 / 370 | 364 / 368 |
| Saved analyses | warm | 16 | 70 / 78 | 197 / 222 | 56 / 61 | 272 / 323 | 108 / 113 |
| Sign in until Start stands | first | 8 | 690 / 728 | 1,124 / 1,185 | 460 / 526 | 1,122 / 1,241 | 1,204 / 1,216 |
| Start | warm | 16 | 35 / 38 | 99 / 130 | 33 / 35 | 140 / 168 | 69 / 82 |

### Dashboard with 20 panels, and the panel editor

| Action | Case | n | 1280-1x | 1280-4x | 390-1x | 390-4x | 1280-1x-net |
|---|---|---|---|---|---|---|---|
| Choose a time range (20 panels) | first | 1 | 254 / 254 | 644 / 644 | 218 / 218 | 717 / 717 | 324 / 324 |
| Choose a time range (20 panels) | again | 11 | 188 / 233 | 516 / 629 | 167 / 256 | 687 / 832 | 345 / 401 |
| Choose another panel type | each | 15 | 18 / 34 | 72 / 132 | 20 / 37 | 97 / 170 | 16 / 63 |
| Edit mode on (20 panels) | first | 5 | 52 / 62 | 182 / 200 | - | - | 37 / 39 |
| Open a panel's menu | first | 1 | 27 / 27 | 105 / 105 | 26 / 26 | 147 / 147 | 19 / 19 |
| Open a panel's menu | again | 11 | 24 / 25 | 103 / 119 | 24 / 26 | 131 / 140 | 18 / 19 |
| Open the dashboard's menu | first | 1 | 19 / 19 | 76 / 76 | 26 / 26 | 125 / 125 | 16 / 16 |
| Open the dashboard's menu | again | 11 | 17 / 31 | 59 / 66 | 21 / 27 | 106 / 129 | 16 / 17 |
| Open the panel editor | first | 5 | 696 / 698 | 840 / 856 | 406 / 679 | 1,086 / 1,126 | 406 / 408 |
| Open the panel editor | again | 10 | 101 / 123 | 380 / 415 | 89 / 107 | 438 / 517 | 103 / 107 |
| Open the share dialog | first | 5 | 341 / 349 | 445 / 448 | 408 / 412 | 736 / 770 | 330 / 331 |
| Open the share dialog | again | 10 | 31 / 42 | 117 / 133 | 76 / 100 | 337 / 380 | 24 / 25 |
| Open the time picker | first | 1 | 40 / 40 | 142 / 142 | 36 / 36 | 150 / 150 | 27 / 27 |
| Open the time picker | again | 11 | 20 / 41 | 86 / 99 | 20 / 25 | 106 / 114 | 17 / 19 |
| Option: a checkbox | each | 20 | 14 / 16 | 33 / 43 | 12 / 15 | 42 / 61 | 9 / 18 |
| Option: a key in a field | each | 30 | 12 / 19 | 31 / 51 | 12 / 26 | 43 / 75 | 12 / 13 |
| Refresh (20 panels) | first | 1 | 250 / 250 | 523 / 523 | 249 / 249 | 620 / 620 | 299 / 299 |
| Refresh (20 panels) | again | 11 | 283 / 317 | 471 / 616 | 282 / 337 | 651 / 766 | 316 / 332 |

### Search and typing

| Action | Case | n | 1280-1x | 1280-4x | 390-1x | 390-4x | 1280-1x-net |
|---|---|---|---|---|---|---|---|
| A key in Explore's editor, 10,000 rows shown | warm | 60 | 12 / 22 | 35 / 44 | 12 / 16 | 31 / 43 | 12 / 21 |
| A key in the query editor | warm | 80 | 13 / 19 | 28 / 35 | 12 / 18 | 29 / 43 | 13 / 20 |
| A key in the question | warm | 130 | 11 / 12 | 25 / 28 | 12 / 12 | 17 / 28 | 12 / 12 |
| Search alert rules: one key | warm | 35 | 28 / 36 | 89 / 109 | 27 / 27 | 60 / 84 | 27 / 34 |
| Search alert rules: result after the last key | warm | 5 | 13 / 13 | 37 / 39 | 12 / 12 | 30 / 31 | 12 / 12 |
| Search dashboards: one key | warm | 45 | 12 / 278 | 25 / 352 | 12 / 287 | 18 / 376 | 12 / 362 |
| Search dashboards: result after the last key | warm | 5 | 278 / 283 | 352 / 357 | 287 / 290 | 376 / 382 | 362 / 363 |
| Search data sources: one key | warm | 35 | 27 / 76 | 59 / 252 | 27 / 82 | 55 / 291 | 27 / 100 |
| Search data sources: result after the last key | warm | 5 | 27 / 28 | 56 / 59 | 27 / 27 | 61 / 63 | 27 / 27 |
| Search in the command palette: one key | warm | 45 | 12 / 166 | 21 / 188 | 11 / 167 | 22 / 182 | 14 / 203 |
| Search in the command palette: result after the last key | warm | 5 | 166 / 166 | 188 / 193 | 167 / 168 | 182 / 195 | 203 / 205 |
| Search saved analyses: one key | warm | 50 | 12 / 283 | 21 / 345 | 13 / 288 | 19 / 375 | 12 / 362 |
| Search saved analyses: result after the last key | warm | 5 | 283 / 291 | 345 / 380 | 288 / 289 | 375 / 386 | 362 / 376 |
| Search settings: one key | warm | 35 | 12 / 25 | 32 / 51 | - | - | 12 / 23 |
| Search settings: result after the last key | warm | 5 | 12 / 12 | 27 / 28 | - | - | 12 / 12 |

### Explore, tables, Ask

| Action | Case | n | 1280-1x | 1280-4x | 390-1x | 390-4x | 1280-1x-net |
|---|---|---|---|---|---|---|---|
| Run a query in Explore (10,000 rows) | first | 5 | 74 / 77 | 172 / 197 | 62 / 78 | 178 / 185 | 117 / 121 |
| Run a query in Explore (10,000 rows) | again | 10 | 34 / 68 | 107 / 162 | 33 / 124 | 108 / 148 | 104 / 109 |
| Run a query in Explore (chart) | first | 5 | 80 / 233 | 321 / 336 | 70 / 80 | 304 / 340 | 178 / 178 |
| Run a query in Explore (chart) | again | 15 | 33 / 34 | 108 / 114 | 33 / 119 | 106 / 566 | 67 / 184 |
| Send a question (first words of the answer) | first | 5 | 64 / 64 | 109 / 112 | 64 / 65 | 110 / 112 | 96 / 96 |
| Sort 10,000 rows (1,000 shown) | first | 5 | 15 / 16 | 41 / 43 | 15 / 16 | 50 / 54 | 14 / 15 |
| Sort 10,000 rows (1,000 shown) | again | 10 | 16 / 18 | 51 / 60 | 17 / 26 | 70 / 79 | 16 / 16 |

### Menus, selects, dialogs, drawers, tabs, lists: opening

| Action | Case | n | 1280-1x | 1280-4x | 390-1x | 390-4x | 1280-1x-net |
|---|---|---|---|---|---|---|---|
| Cards or list of dashboards | first | 2 | 32 / 41 | 119 / 160 | - | - | 49 / 81 |
| Cards or list of dashboards | again | 12 | 34 / 42 | 112 / 128 | - | - | 37 / 44 |
| Choose a sort order (the select shows it) | first | 2 | 56 / 57 | 157 / 297 | - | - | 91 / 127 |
| Choose a sort order (the select shows it) | again | 12 | 53 / 59 | 144 / 162 | - | - | 86 / 92 |
| Open Account menu | first | 6 | 15 / 15 | 32 / 35 | 14 / 15 | 35 / 58 | 14 / 15 |
| Open Account menu | again | 18 | 15 / 21 | 19 / 24 | 15 / 16 | 21 / 23 | 15 / 15 |
| Open Command palette | first | 6 | 24 / 26 | 85 / 85 | 23 / 24 | 80 / 83 | 26 / 28 |
| Open Command palette | again | 18 | 18 / 19 | 50 / 53 | 17 / 18 | 49 / 52 | 17 / 32 |
| Open Data source details | first | 6 | 38 / 40 | 140 / 147 | - | - | 40 / 44 |
| Open Data source details | again | 18 | 28 / 32 | 111 / 117 | - | - | 31 / 35 |
| Open Dialog: add member | first | 6 | 34 / 36 | 109 / 114 | 32 / 36 | 116 / 120 | 36 / 41 |
| Open Dialog: add member | again | 18 | 24 / 27 | 76 / 86 | 22 / 25 | 76 / 81 | 24 / 28 |
| Open Dialog: new dashboard | first | 6 | 17 / 18 | 52 / 53 | 17 / 17 | 54 / 59 | 16 / 23 |
| Open Dialog: new dashboard | again | 18 | 17 / 17 | 33 / 35 | 17 / 18 | 34 / 37 | 17 / 26 |
| Open Filter sheet of dashboards | first | 6 | - | - | 17 / 24 | 54 / 57 | - |
| Open Filter sheet of dashboards | again | 18 | - | - | 17 / 26 | 36 / 41 | - |
| Open Help menu | first | 6 | 15 / 16 | 38 / 40 | - | - | 15 / 15 |
| Open Help menu | again | 18 | 15 / 16 | 19 / 22 | - | - | 15 / 16 |
| Open Import menu | first | 6 | 16 / 16 | 43 / 47 | - | - | 16 / 23 |
| Open Import menu | again | 18 | 16 / 17 | 25 / 29 | - | - | 16 / 16 |
| Open Navigation drawer | first | 6 | - | - | 16 / 16 | 44 / 45 | - |
| Open Navigation drawer | again | 18 | - | - | 66 / 66 | 85 / 88 | - |
| Open New menu | first | 6 | 16 / 16 | 40 / 48 | - | - | 15 / 15 |
| Open New menu | again | 18 | 15 / 16 | 20 / 21 | - | - | 15 / 16 |
| Open Select: role of a member | first | 6 | 18 / 18 | 65 / 73 | - | - | 17 / 18 |
| Open Select: role of a member | again | 18 | 16 / 16 | 25 / 28 | - | - | 16 / 16 |
| Open Select: sort of dashboards | first | 6 | 16 / 16 | 40 / 43 | - | - | 16 / 16 |
| Open Select: sort of dashboards | again | 18 | 16 / 16 | 23 / 25 | - | - | 16 / 17 |
| Open Select: tags of dashboards | first | 6 | 16 / 16 | 43 / 46 | - | - | 16 / 17 |
| Open Select: tags of dashboards | again | 18 | 16 / 16 | 23 / 26 | - | - | 16 / 16 |
| Switch in settings (it shows the new state) | first | 2 | 19 / 34 | 76 / 115 | 20 / 34 | 75 / 112 | 106 / 114 |
| Switch in settings (it shows the new state) | again | 12 | 16 / 24 | 63 / 80 | 17 / 23 | 61 / 79 | 104 / 124 |
| Tabs of members | first | 2 | 20 / 47 | 72 / 146 | 20 / 40 | 72 / 155 | 21 / 52 |
| Tabs of members | again | 12 | 16 / 45 | 50 / 136 | 17 / 41 | 54 / 144 | 16 / 46 |
| Views beside the list (all, favorites) | first | 2 | 28 / 40 | 53 / 102 | - | - | 58 / 103 |
| Views beside the list (all, favorites) | again | 10 | 23 / 30 | 52 / 57 | - | - | 55 / 60 |

### The same: closing

| Action | Case | n | 1280-1x | 1280-4x | 390-1x | 390-4x | 1280-1x-net |
|---|---|---|---|---|---|---|---|
| Close Account menu | first | 6 | 10 / 11 | 12 / 24 | 10 / 10 | 13 / 23 | 10 / 11 |
| Close Account menu | again | 18 | 11 / 11 | 11 / 12 | 10 / 12 | 12 / 22 | 10 / 11 |
| Close Command palette | first | 6 | 12 / 12 | 29 / 30 | 11 / 12 | 28 / 29 | 12 / 12 |
| Close Command palette | again | 18 | 12 / 12 | 20 / 32 | 11 / 12 | 22 / 32 | 12 / 12 |
| Close Data source details | first | 6 | 37 / 38 | 132 / 141 | - | - | 41 / 44 |
| Close Data source details | again | 18 | 32 / 36 | 115 / 126 | - | - | 33 / 39 |
| Close Dialog: add member | first | 6 | 13 / 27 | 46 / 49 | 13 / 14 | 44 / 48 | 27 / 27 |
| Close Dialog: add member | again | 18 | 13 / 26 | 39 / 44 | 12 / 13 | 39 / 46 | 13 / 27 |
| Close Dialog: new dashboard | first | 6 | 13 / 14 | 27 / 28 | 12 / 13 | 26 / 28 | 13 / 13 |
| Close Dialog: new dashboard | again | 18 | 13 / 13 | 22 / 26 | 13 / 13 | 22 / 25 | 13 / 13 |
| Close Filter sheet of dashboards | first | 6 | - | - | 12 / 13 | 26 / 28 | - |
| Close Filter sheet of dashboards | again | 18 | - | - | 13 / 13 | 22 / 28 | - |
| Close Help menu | first | 6 | 11 / 11 | 24 / 26 | - | - | 10 / 22 |
| Close Help menu | again | 18 | 11 / 11 | 11 / 15 | - | - | 10 / 11 |
| Close Import menu | first | 6 | 12 / 12 | 18 / 19 | - | - | 11 / 12 |
| Close Import menu | again | 18 | 12 / 12 | 16 / 19 | - | - | 12 / 12 |
| Close Navigation drawer | first | 6 | - | - | 11 / 21 | 30 / 31 | - |
| Close Navigation drawer | again | 18 | - | - | 12 / 12 | 26 / 32 | - |
| Close New menu | first | 6 | 11 / 11 | 13 / 26 | - | - | 10 / 11 |
| Close New menu | again | 18 | 11 / 13 | 11 / 12 | - | - | 11 / 16 |
| Close Select: role of a member | first | 6 | - | - | - | - | - |
| Close Select: role of a member | again | 18 | - | - | - | - | - |
| Close Select: sort of dashboards | first | 6 | 12 / 12 | 18 / 24 | - | - | 12 / 12 |
| Close Select: sort of dashboards | again | 18 | 12 / 12 | 15 / 17 | - | - | 12 / 12 |
| Close Select: tags of dashboards | first | 6 | 12 / 12 | 18 / 24 | - | - | 12 / 12 |
| Close Select: tags of dashboards | again | 18 | 12 / 12 | 16 / 16 | - | - | 12 / 12 |
| Close a panel's menu | first | 1 | 12 / 12 | 46 / 46 | 12 / 12 | 63 / 63 | 12 / 12 |
| Close a panel's menu | again | 11 | 12 / 15 | 44 / 47 | 12 / 16 | 62 / 72 | 12 / 12 |
| Close the dashboard's menu | first | 1 | 12 / 12 | 49 / 49 | 34 / 34 | 119 / 119 | 11 / 11 |
| Close the dashboard's menu | again | 11 | 12 / 13 | 42 / 43 | 35 / 37 | 156 / 203 | 12 / 14 |

### Dragging and resizing a panel

| Action | Profile | n | Frame, median | Frame, 95 % | Slowest frame | Longest task |
|---|---|---|---|---|---|---|
| Drag a panel | 1280-1x | 15 | 17 | 17 | 20 | 0 |
| Drag a panel | 1280-1x-net | 15 | 17 | 17 | 17 | 0 |
| Drag a panel | 1280-4x | 15 | 17 | 18 | 29 | 0 |
| Resize a panel | 1280-1x | 15 | 17 | 17 | 36 | 0 |
| Resize a panel | 1280-1x-net | 15 | 17 | 17 | 28 | 0 |
| Resize a panel | 1280-4x | 15 | 17 | 35 | 95 | 90 |

### What React draws

One pass at 1280 px, full speed, with React's profiling build. "Same props": components drawn again although nothing they were given had changed
(without those the React Compiler already leaves out).

| Action | Commits | Components drawn | Same props | In React, ms |
|---|---|---|---|---|
| Go to Dashboards | 11 | 934 | 115 | 34 |
| Go to Explore | 14 | 294 | 75 | 42 |
| Go to Alerting | 10 | 5,769 | 219 | 163 |
| Go to Data sources | 9 | 1,165 | 105 | 23 |
| Go to Administration | 18 | 1,005 | 164 | 28 |
| Go to Admin: members | 5 | 1,291 | 743 | 16 |
| Go to Start | 6 | 775 | 404 | 11 |
| Go to Dashboards again | 8 | 639 | 75 | 10 |
| Go to Dashboard with 20 panels | 52 | 1,311 | 191 | 168 |
| Refresh 20 panels | 49 | 3,263 | 526 | 105 |
| Open the time picker | 5 | 90 | 4 | 3 |
| Choose a time range | 48 | 2,934 | 498 | 83 |
| Edit mode on | 2 | 335 | 7 | 9 |
| Drag a panel | 17 | 856 | 69 | 30 |
| Open a panel's menu | 1 | 487 | 7 | 10 |
| Open the panel editor | 15 | 719 | 68 | 33 |
| Change an option | 2 | 94 | 69 | 1 |
| A key in the dashboards' search | 7 | 747 | 178 | 11 |
| Open the account menu | 1 | 33 | 1 | 1 |
| Open the command palette | 3 | 131 | 51 | 8 |
| A key in the command palette | 4 | 129 | 78 | 5 |
| Collapse the sidebar | 2 | 51 | 5 | 4 |
| Open the dialog for a new dashboard | 1 | 57 | 22 | 3 |
| Open a member's role | 2 | 2 | 1 | 1 |
| A key in the settings' search | 1 | 8 | 1 | 6 |
| Sort 10,000 rows | 2 | 140 | 4 | 4 |
| Run a query in Explore | 8 | 185 | 31 | 22 |
| Run 10,000 rows in Explore | 4 | 153 | 28 | 8 |
| A key in Explore's editor | 3 | 81 | 17 | 5 |
| A key in the rules' search | 2 | 1,097 | 223 | 11 |

## Motion

Durations are tokens (`ui/src/styles/tokens.css:329-350`); `docs/design/feel.md` allows 90 to 250 ms. Colours on hover and focus change in 120 ms.
Menus, selects, dialogs, popovers, tabs and page changes have **no** transition. Over 150 ms:

| Duration | What | Where | Delays an action |
|---|---|---|---|
| 480 ms | the light over the sign-in's crystal | `auth/auth.css:1092` | **yes**, with the check's 280 ms (SN-5) |
| 220 ms | sidebar between column and rail | `shell/shellUx.css:1558,1575` | no |
| 220 ms | the hidden sidebar's peek | `shell/shellUx.css:1607,1633,1637` | it waits 150 ms to open and 300 to close (`shell/useSidebarPeek.ts:17-18`), on purpose |
| 180 ms | the phone's drawer and what lies behind it | `shell/shellUx.css:1863,1874` | no; a tap in it works meanwhile |
| 180 ms | panels giving way while one is moved | `features/dashboards/dashboards.css:1033` | no |
| 180 ms | a message coming in | `components/toast.css:70` | no |
| 180 ms | background of a changed row | `components/settingRow.css:22`, `components/fileValuesCard.css:28`, `features/admin/server/updates.css:138`, `auth/auth.css:25` | no |
| 180 ms after 150 | the mark while the app loads | `styles/base.css:75` | no |
| 240 to 480 ms | icons in motion | `styles/components.css:69-133` | no, except the check at the sign-in |
| 0.8 s, 1.4 s | busy icon, skeleton | `styles/components.css:326` | no end |

Nothing here needs to be shorter but the sign-in.

## The guard

`ui/e2e/snappy/guard.snappy.ts` measures eight interactions nine times each, at 1280 px and 4x, after two rounds that do not
count. The number is the median; on a machine slower than the reference (a fixed script takes 140 ms, as in the bundle
budget's page load test) it is divided by how much slower, on a faster one it stays. It only reports; with `SNAPPY_GUARD=1` a
number over its limit fails, and it then refuses any profile but `1280-4x`. It fails in any case when what a step waits for
does not come, when a panel shows an error, and when the calibration is more than three times the reference.

It sees changes of the document only. What is drawn on a canvas (time series) or inside an SVG is not in the numbers, and a
request counts as answered when its headers arrive. "20 panels updated" is therefore not "20 charts drawn": slower drawing of
a chart can go unseen.

First measured on the kit's branch with six runners (run 52989400531); measured again on 2027-01-02 on main with the full
width and faster loading (#1067) and the new Explore (#1028), with two runners (run 53305042766):

| Interaction | Six runners, before: median | Now, at the reference | Limit before | Limit |
|---|---|---|---|---|
| Open the account menu | 24 | 29, 33 | 40 | 40 |
| Open a dialog | 30 | 30, 33 | 50 | 50 |
| Change to a list of 300 | 125 | 192, 207 | 190 | 190 |
| Change to the alert rules | 477 | 338, 357 | 750 | 540 |
| Refresh 20 panels: first answer | 115 | 141, 141 | 180 | 180 |
| Choose a time range: 20 panels updated | 487 | 492, 532 | 750 | 750 |
| Open a panel's menu in edit mode | 66 | 70, 74 | 100 | 100 |
| A key in the query editor | 24 | 27, 28 | 40 | 40 |

A limit is about 1.5 times the median, rounded up, never under the slowest one seen, and it only comes down: where 1.5 times
the new numbers would be higher, it stays. So the guard finds an interaction that became half as slow again, not one that lost
10 %. By the same margin it would not see the loss of what #1067 won on Refresh and the time range, and hardly on the alert
rules (477 before).

**Open:** the list of 300 is over its limit on both new runners (192 and 207 ms against 190, from a median of 125). The limit
is not raised; the cause was not looked up.

The guard is not part of the gate and nothing fails a pull request over it. It stays report-only for two weeks, from
2027-01-02; only after that may it block. When a finding is fixed its limit comes down in the same pull request.

## Not measured

- Firefox, Safari and real phones: 390 px is a narrow window in Chromium with a slowed processor. Touch, the on-screen keyboard and iOS are not in it.
- A Windows server, PostgreSQL, a server under load, HTTPS and HTTP/2 through a proxy.
- Slow sources: every query here answers in milliseconds.
- A real AI model: Ask is measured up to the first words of a stand-in that answers at once.
- Graph, map, logs and document panels, Live mode, TV mode, public pages, the handbook, plugins' pages, alert rule editor, report editor, pattern builder.
- In the panel editor: selects and colour fields; measured are checkboxes, text fields, and the choice of the panel type.
- German, the other themes, screens over 1280 px, and memory over a long session.
- Four of the dashboard's 20 queries answer 50 to 100 ms later than the others although the database is as quick; that is
  the server's side and was not followed.
- What the fixes gain. The gains above are estimates from the parts measured.
