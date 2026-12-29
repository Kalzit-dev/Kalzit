# Glitch sentinels before 0.8.9: triage (2026-12-22)

What the glitch sentinels (`ui/e2e/README.md`, "Glitch sentinels") reported and did not know in the
last full run on main, 50907105889 at `1221e7dc0`: 45 keys on Linux, 48 on Windows, 56 different
ones together. Each was traced to the test that produced it, and that test read for answers and
changes it makes on purpose, before anything was called a fault. No product code was changed here.

| Verdict | Keys |
| --- | ---: |
| Wrong alarm: the test causes it, or the measure does not hold | 12 |
| Not judged: long frames, which have no measured limit yet | 5 |
| Fixed by #753, merged since | 1 |
| Real fault | 38 |

The server error on the profile page (GT-1) is no fault: `toast.spec.ts` answers that save itself
with 500. Of the five requests sent twice, one is real (GT-20) and only wasteful: it reads. None
of them writes anything twice.

`L` is Linux, `W` is Windows. Findings `FR-…` are in `final-run-089.md`, `SEN-…` in `sentinels.md`.

## Wrong alarms

| Id | Page | Run | What | Sev. | Why it is none | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GT-1 | /account/profile | L, W | Error toast "Something went wrong on the server" | none | The test answers the save with 500 on purpose (`page.route`, once), to see the error above the Undo toast. The server never failed. | `toast.spec.ts` | declared in the test (`glitches.allow`) |
| GT-2 | /account/profile | L, W | `PATCH /api/me/preferences` twice in 0.5 s | none | The same test: the first of the two is the one answered with 500, the second is the same choice made again. | `toast.spec.ts` | declared in the test |
| GT-3 | /explore/saved/:id | L, W | `POST …/analyses/:id/opens` twice in 0.8 s | none | The focus ring check clicks the current entry and goes back, so the analysis is opened twice, and each opening counts. | `focus-rings.spec.ts` | not a fault |
| GT-4 | /dashboards/:id/history | L | `POST …/dashboards/:id/views` twice in 0.9 s | none | As GT-3. | `focus-rings.spec.ts` | not a fault |
| GT-5 | /dashboards/:id | W | `PUT …/panels/shop/view-state` twice in 0.35 s | none | The test moves the page's clock ahead, so the pause of 0.6 s between two saves passes in less real time; the time bar is opened and closed back to the same state. | `graph-timebar.spec.ts` | not a fault |
| GT-6 | /dashboards/:id | L, W | Scroll jumps of `main` and of the page (2 keys) | none | The test calls `scrollIntoViewIfNeeded()` on each panel. | `panel-clipping.spec.ts` | not a fault |
| GT-7 | /admin/org/members | L, W | Scroll jump of the page | none | Playwright scrolls the row's button into view before it clicks. | `glitch-rules.spec.ts`, phone | not a fault |
| GT-8 | /admin/server/datasources | L, W | Scroll jump of the section list | none | The list brings the current section into view, as it should. | `focus-rings.spec.ts` | not a fault |
| GT-9 | /admin/org/members, /dashboards/:id/panels/new | L, W | Focus lost from a dialog's button (2 keys) | none | The focus ring check takes the focus away itself (`blur()`) to start its Tab walk. | `focus-rings.spec.ts` | not a fault |
| GT-10 | /admin/server/organizations/:id | L, W | Layout shift 0.381 of the section | none | Only in the test that rebuilds the bug of #511: it hides the header's buttons and changes the title's style by hand. The value is the same in all six reports looked at. FR-89 rests on this key too. | `layout-rules.spec.ts`, "header rule" | confirmed: the sweep opens this page and its tabs in 16 variants, and none moves by 0.1 |

## Not judged

| Id | Page | Run | What | Sev. | Why it is not judged | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GT-11 | /setup, /admin/server/about, /explore, /dashboards/:id (no script, `import.then`, `setTimeout`, `ResizeObserver`) | L, W | Long frames of 258 to 436 ms (5 keys) | open | First load, or frames with no script to blame, on a shared runner that also runs the server and the databases. The category has no measured limit yet (SEN-11). | glitches.md | not judged; needs a limit measured on a person's machine |

## Fixed by a pull request of the final run (#753, merged)

| Id | Page | Run | What | Sev. | Proposed fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GT-12 | /dashboards/:id | W | Focus lost after an entry of the Add pane is chosen | low | FR-94 | `glitch-rules.spec.ts` | fixed in #753 |

## Real faults, worst first

| Id | Page | Run | What | Sev. | Proposed fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GT-14 | /dashboards/:id, panel editors, /explore, /explore/saved/:id | L, W | Graphs hold the page for 0.25 to 2.1 s (`onclick`, `MessagePort`, `Response.text`, `setTimeout`, picture export; 11 keys): clicks and typing wait | medium | FR-93: no algorithm runs in the browser; profile the drawing and the layout first | `graph-algorithms.spec.ts` (2125 ms, W), `graph-filters.spec.ts` (998 ms, L) | fixed in part for 0.9.0 (../performance/graph-drawing-090.md); the picture export draws without reading the graph again (GD-6), `Response.text` is the drawing after an answer; what is left is GD-5 and the copy of the panel's styles |
| GT-15 | /alerting/contact-points/:id | L, W | After "Done" in the secret dialog the keyboard focus is nowhere; the next Tab starts at the top | medium | SEN-8: give the focus to the page's heading or the save bar's place when the opener is gone (`Dialog.tsx`) | `alerting-redesign.spec.ts` | fixed for 0.9.0 (`focusReturn.ts`) |
| GT-16 | /dashboards, /dashboards/:id/panels/:id/edit | W | The same after creating a dashboard and after saving in the panel editor's dialog (2 keys) | medium | as GT-15 | `flows.spec.ts`, `panel-axes-legend.spec.ts` | open |
| GT-17 | /admin/server/organizations/:id | L | The audit tab's filters move by 0.246 when the entries arrive (phone) | medium | SEN-2: keep the filter row's height | `ui-kit-086.spec.ts` | fixed (#805) |
| GT-18 | /reports/:id/preview, /admin/server/ai, /dashboards/:id (held graph) | L, W | Layout shifts of 0.16 to 0.19 (3 keys): cards or crumbs come in above what is there | medium | Keep the height of what is still loading; FR-91 for the held graph (its answers are the test's own, the movement is the page's) | `frames.spec.ts`, `glitch-rules.spec.ts`, `graph-held.spec.ts` | open |
| GT-19 | / | L | Quick links on Start move by 0.18 | medium | SEN-1 | `panel-clipping.spec.ts`, `ui-kit-086.spec.ts` | fixed (#805) |
| GT-13 | /admin/server/about | L, W | Layout shifts of 0.158 and 0.221 (2 keys) | medium | FR-88: keep the cards' height until their data is there | `about.spec.ts`, `glitch-rules.spec.ts` | partly, see FR-88 in `final-run-089.md`: fixed for the server admin in #753 (7ac48fcc0) and #767 (6bec371fc); a viewer in #805 |
| GT-20 | /alerting/rules/new | L, W | `POST …/alerting/policies/route` twice within 28 ms to 0.5 s with the same body | low | FR-95: its query is under the policies' key, so saving a policy or rule asks again; give it a key of its own or a short `staleTime`. It only reads | `alerting.spec.ts`, `alerting-redesign.spec.ts` | fixed in #767 (6bec371fc) |
| GT-21 | /alerting/rules/:id, /alerting/rules/:id/edit | L, W | Layout shifts of 0.137 to 0.169 (3 keys) | low | Keep the height of the activity card and of the steps' last line | `frames.spec.ts`, `focus-rings.spec.ts` | open |
| GT-22 | /explore, /explore/saved/:id | L, W | Layout shifts of 0.102 to 0.152 (5 keys): side pane, graph summary, projection step, help footer, graph body | low | SEN-5, FR-92: keep the summary line's and the side pane's place | `layout.spec.ts`, `graph.spec.ts`, `opensearch.spec.ts`, `graph-explorations.spec.ts` | open |
| GT-23 | Panel editor | L, W | The step catalog moves by 0.141 when its key hints appear | low | FR-92 | `graph-algorithms.spec.ts` | fixed in #767 (6bec371fc) |
| GT-24 | /admin/server/network, updates, backups, plugins, /admin/org/members, /admin/org/teams/:id, /admin/server/organizations/:id/teams/:id, /reports/new | L, W | Layout shifts of 0.102 to 0.165 (7 keys) when the cards' data arrives | low | FR-90, SEN-7: a placeholder of the final height | `layout.spec.ts`, `frames.spec.ts`, `a11y.spec.ts`, `plugins.spec.ts` | fixed: backups, network and a new report whose status comes late (#805), team pages (#878); updates, plugins and members stood still in `load-shifts.spec.ts` before |

## What the UI sweep found besides

The sweep on GitHub (`ui/e2e/README.md`, "The UI sweep on GitHub") opened every page in German and
English in Chromium, Firefox and WebKit (runs 50964391601 at `e8f29a2ea` and 51043612802 at
`022536c13`). What it found and no
list above or `final-run-089.md` names, worst first. Counted once per fault, not per page.

| Id | Page | Engine | What | Sev. | Proposed fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SW-1 | /admin/org/audit, /admin/server/audit, phone | all | "Pick a date on a calendar" makes the page a million pixels wide (999,682 px in Chromium and WebKit, 17,895,338 px in Firefox); the days lie outside the screen | high | `dateField.css`: the popover is `max-content` wide and the calendar's table `100%`; give the popover a width | `glitch-rules`, 360 px | fixed in #770 (54a7afbfd) |
| SW-2 | /alerting/policies, /alerting/policies/new, /alerting/policies/:id | all | When the alerting status fails or is refused, the page loads for ever: no error, no retry | high | `PolicyEditorPage.tsx`, `PoliciesPage.tsx`: the policies wait for `status`; show the status' own error | answers failing and refused | fixed in #770 (54a7afbfd) |
| SW-3 | /reports/:id/preview | WebKit, Safari | The frame of the PDF stays empty: "Refused to load blob: … frame-ancestors". "Open" and "Download" stand in the card beside it, but nothing says that the preview is missing | medium | WebKit applies the page's own `frame-ancestors 'none'` to the blob the page made. Best: serve the PDF from an address of its own with `frame-ancestors 'self'`; Safari then opens it in the frame. Else the page can notice it, see "SW-3 in Safari" below | probe in Safari 27.2 and WebKit on macOS, run 51012871335 | fixed for 0.9.0: #832 serves the PDF from an address of its own; seen in Safari 27.2 (run 52282443318). The note of #770 (54a7afbfd) stays for a copy the page made itself |
| SW-4 | /admin/server/updates | all | "Loading…" stays above the error when the state cannot be read | low | Show one of the two | answers failing and refused | fixed in #770 (54a7afbfd) |
| SW-5 | /help/installation, phone | all | Lines are cut off at the right by 36 to 63 px | medium | `help__body`: let long file names break | pages, 360 px | fixed in #755 (101d0ffcd) by its list rule, checked at 320, 360 and 390 px in #770 (54a7afbfd) |
| SW-7 | /register (inbox), phone | Firefox, WebKit; German in all | Title and text are cut by 4 px; in German the wait text runs out of its button | low | Let the button's text wrap | pages, `frames` | fixed in #770 (54a7afbfd) |
| SW-8 | "No access", dashboard, playlist, data source and app that cannot be shown | all | The page has no `h1`; the title is an `h2` or missing (58 pages as editor, 59 as viewer, 8 with failing answers) | low | One heading level for full-page states | roles and answers | open, 0.9.0 |
| SW-9 | /admin/org/audit, /admin/server/audit | all | Raw field names in the entries: `contactPoints`, `routing`, `seenTips`, `isServerAdmin`; on the plugin page the shape `frame` | low | Names from the catalog | text rules | fixed in #884 |
| SW-10 | /alerting/rules/:id, its history, /alerting/policies | Chromium, WebKit | The accessible name lacks the visible text (`.toolbar-menu__button`, the root policy) | low | Begin the name with the visible text | axe | open, 0.9.0 |
| SW-11 | /alerting/contact-points/new and :id, /help/installation, phone | Chromium, WebKit | Code boxes that scroll sideways cannot be reached with the keyboard | low | `tabindex="0"` and a name | axe | fixed for 0.9.0 (`useScrollStop.ts`: contact points, `help/GuideBlocks.tsx`) |
| SW-13 | Teams, members, provisioning, plugins, data sources, about, rule and policy editor | all | Texts wider than their boxes: "+3 more teams", narrow table heads, "Active", links | low | Per place | pages | partly: members, provisioning and data sources in #884; the rest open, 0.9.0 |
| SW-14 | Panel editors, dashboard editing, instances, provisioning, data source drawer | all, mostly German | Cut focus rings, buttons on two lines, tabs 2 px too wide, a scroller in a scroller | low | Per place | guards | rings fixed for 0.9.0 (`focus-rings.known.json` is empty; the German "new panel" is measured in `keyboard-focus.spec.ts`); the views of the panel options, the buttons of the data source drawer and provisioning in #884; the rest open, 0.9.0. No fault: the ring round one half of a split button, each half is a control of its own |
| SW-15 | /alerting/rules/new, /admin/server/outbound, /explore/saved/:id | Firefox, WebKit | "ResizeObserver loop completed with undelivered notifications" now and then | low | Move the change into the next frame | console | open, 0.9.0 |
| SW-17 | Handbook: installation (all), provisioning (Chromium), phone | all | The whole page is wider than the screen; titles and text run out at the right | medium | A code line, table or list entry that does not break holds the article open: let it break or scroll in its own box | pages and `glitch-rules`, 360 px, run 51012871335 | fixed in #770 (54a7afbfd) |
| SW-18 | Handbook, every article | all | Focus rings are cut in the two lists beside the article and on the search field; on a phone the headings of 43 articles run out of their line | low | Room for the ring inside the scrolling lists (`hb-*.css`) | `focus-rings`, `glitch-rules`, pages | rings fixed for 0.9.0 (`handbook.css`, measured in `handbook.spec.ts`); the headings on a phone open, 0.9.0 |
| SW-19 | Handbook, phone | all | Small targets: links in the text, the contents list, the search field, the footer's link. The skip link in that list is hidden on purpose and no fault | low | At least 24 px, 44 px for the search and the contents | `glitch-rules`, 360 px | partly: the links in the text, the pictures and the search field in #884; the contents list and the footer open, 0.9.0 |
| SW-20 | Handbook | all | Two tables of the articles "export" and "warehouses" carry the same name for a screen reader; the contents list of "https" does not line up; code and tables scroll inside the scrolling page | low | Per place | axe, `glitch-rules` | partly: tables no longer scroll on a phone since #884; the rest open, 0.9.0 |
| SW-21 | /members (as an editor), /reports/:id, phone | all | The section does not line up with the title; the recipient's remove button sticks out of its chip | low | Per place | `glitch-rules`, `frames` | open, 0.9.0 |
| SW-22 | /admin/org/service-accounts with an account, phone | all | The name that opens an account is a target 20 px high; the table is wider than its frame (427 px in 326 px); the account's card has a Close below its title; the days of the token dialog's calendar are 40 px wide, not 44 | low | Per place | `glitch-rules`, state "token dialog calendar", runs 51064832132 and 51067777939 | fixed in #884 |
| SW-23 | /dashboards, phone | all | The star, the name and the menu of a dashboard each take a line of their own, so the list is very long | low | One line per dashboard, with the phone layout of the list (M-7) | pages, 360 px | belongs to #818 |

### Wrong alarm of the sweep

| Id | Page | What | Why it is none | Status |
| --- | --- | --- | --- | --- |
| SW-6 | /dashboards | The dashboard's name shows no keyboard focus | The ring is on the whole row on purpose (`.dashboard-row:has(.dashboard-row__link:focus-visible)`, `dashboards.css`); the check looked no higher than two elements above the link | the check looks at the row too, with a probe (`support/audit.ts`, `ui.sweep.ts`) |
| SW-12 | Playlist on a TV | In Chromium the page is 10 px wider than what is seen | The dashboard covers the whole window and the page is not wider than it (looked at again in #770) | not a fault |
| SW-16 | Any page, no pattern | In WebKit on Linux 58 of 2,544 views (run 50980332518), 28 (run 51002360630) and 47 (run 51012871335) in part of the pages got no answer to the page's own address within 60 s; nearly all opened on the second try | The browser's fault, not Kalzit's: a bare Node server without any Kalzit code shows the same, 30 of 2,500 views, and it had received and answered each of those requests. WebKit on macOS: 0 of 2,500; Safari 27.2: 0 of 500 (run 51012871335). While a page of Kalzit hung, the server answered the same address to another client in milliseconds. The report preview that never opened for the editor was the same hang: it opens on the first look since | the sweep looks again, up to five times where WebKit never began with the page, and says how the server took the request (`sweep/visit.ts`) |

Two lines of the console are no fault either. Firefox's 36,000 warnings "Empty string passed to
getElementById()" came from the tests' own scripts, which are corrected. WebKit's "stars" and
"recents … due to access control checks" are requests cut off because the test left the page. The
sentinels' `chunk-load-failed` in WebKit ("Importing a module script failed", "Unable to preload
CSS") most likely is the same: nearly all name Start, which the guards leave right after signing in,
and the walks that wait for each page have none. Firefox and Chromium have none at all.

Nor is the phone's navigation that WebKit still showed at 1280 px on /admin/org/alerting (run
51043612802, two menus). The page was opened at 360 px and then widened, 40 times per engine (run
51067777939): Kalzit changed to the wide layout every time. Once WebKit told the page late: the
window and `matchMedia` said 1280 px at 27 ms, `resize` and the `change` event came at 776 ms, and
Kalzit followed 44 ms later. Otherwise the event came within 33 ms. The check waits for the layout
now.

### SW-3 in Safari

What a page sees of the frame, measured in Safari 27.2 itself and in WebKit on macOS with a small
page that sends Kalzit's policy (run 51012871335):

| | PDF refused (today) | PDF shown |
| --- | --- | --- |
| `navigator.pdfViewerEnabled` | `true` | `true` |
| `load` of the frame | comes | comes |
| `frame.contentDocument` | `null` | a document with `contentType` `application/pdf` |
| `securitypolicyviolation` on the page | none | none |

So the line #753 added cannot appear in Safari, but the page can notice: after `load`, no document
in the frame means that Safari shows nothing, and "Open" and "Download" belong in its place. This
holds in WebKit only: Firefox answers `null` for a frame of a PDF in every case. An address of its
own for the PDF (`frame-ancestors 'self'`) needs no such test and gives Safari the preview.

## What to change in the sentinels

- `POST …/alerting/policies/route` only reads: it belongs in `READ_ONLY_POST_ROUTES`
  (`support/glitches.ts`) once GT-20 is fixed; until then the report keeps it in sight.
- The focus ring check could pause the sentinels while it takes the focus away itself (GT-3, GT-4,
  GT-9), and the header rule's probe while it rebuilds the bug (GT-10): six keys less in each report.
- Long frames need a limit measured on a person's machine before they can say anything (GT-11).
