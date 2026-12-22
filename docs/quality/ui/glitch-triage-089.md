# Glitch sentinels before 0.8.9: triage (2026-12-22)

What the glitch sentinels (`ui/e2e/README.md`, "Glitch sentinels") reported and did not know in the
last full run on main, 50907105889 at `1221e7dc0`: 45 keys on Linux, 48 on Windows, 56 different
ones together. Each was traced to the test that produced it, and that test read for answers and
changes it makes on purpose, before anything was called a fault. No product code was changed here.

| Verdict | Keys |
| --- | ---: |
| Wrong alarm: the test causes it, or the measure does not hold | 17 |
| Fixed by an open pull request (#753) | 3 |
| Real fault | 36 |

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
| GT-10 | /admin/server/organizations/:id | L, W | Layout shift 0.381 of the section | none | Only in the test that rebuilds the bug of #511: it hides the header's buttons and changes the title's style by hand. The value is the same in all six reports looked at. FR-89 rests on this key too. | `layout-rules.spec.ts`, "header rule" | @ORG@ |
| GT-11 | /setup, /admin/server/about, /explore, /dashboards/:id (no script, `import.then`, `setTimeout`, `ResizeObserver`) | L, W | Long frames of 258 to 436 ms (5 keys) | none | First load, or frames with no script to blame, on a shared runner that also runs the server and the databases. The category has no measured limit yet (SEN-11). | glitches.md | not judged; needs a limit measured on a person's machine |

## Fixed by an open pull request

| Id | Page | Run | What | Sev. | Proposed fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GT-12 | /dashboards/:id | W | Focus lost after an entry of the Add pane is chosen | low | FR-94 | `glitch-rules.spec.ts` | fixed in #753 |
| GT-13 | /admin/server/about | L, W | Layout shifts of 0.158 and 0.221 (2 keys) | medium | FR-88: keep the cards' height until their data is there | `about.spec.ts`, `glitch-rules.spec.ts` | smaller in #753 (0.292 to about 0.105), still just over the limit of 0.1 |

## Real faults, worst first

| Id | Page | Run | What | Sev. | Proposed fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GT-14 | /dashboards/:id, panel editors, /explore, /explore/saved/:id | L, W | Graphs hold the page for 0.25 to 2.1 s (`onclick`, `MessagePort`, `Response.text`, `setTimeout`, picture export; 11 keys): clicks and typing wait | medium | FR-93: work out layout and algorithms in the worker | `graph-algorithms.spec.ts` (2125 ms, W), `graph-filters.spec.ts` (998 ms, L) | open, planned for 0.9 |
| GT-15 | /alerting/contact-points/:id | L, W | After "Done" in the secret dialog the keyboard focus is nowhere; the next Tab starts at the top | medium | SEN-8: give the focus to the page's heading or the save bar's place when the opener is gone (`Dialog.tsx`) | `alerting-redesign.spec.ts` | open |
| GT-16 | /dashboards, /dashboards/:id/panels/:id/edit | W | The same after creating a dashboard and after saving in the panel editor's dialog (2 keys) | medium | as GT-15 | `flows.spec.ts`, `panel-axes-legend.spec.ts` | open |
| GT-17 | /admin/server/organizations/:id | L | The audit tab's filters move by 0.246 when the entries arrive (phone) | medium | SEN-2: keep the filter row's height | `ui-kit-086.spec.ts` | open |
| GT-18 | /reports/:id/preview, /admin/server/ai, /dashboards/:id (held graph) | L, W | Layout shifts of 0.16 to 0.19 (3 keys): cards or crumbs come in above what is there | medium | Keep the height of what is still loading; FR-91 for the held graph (its answers are the test's own, the movement is the page's) | `frames.spec.ts`, `glitch-rules.spec.ts`, `graph-held.spec.ts` | open |
| GT-19 | / | L | Quick links on Start move by 0.18 | medium | SEN-1 | `panel-clipping.spec.ts`, `ui-kit-086.spec.ts` | open |
| GT-20 | /alerting/rules/new | L, W | `POST …/alerting/policies/route` twice within 28 ms to 0.5 s with the same body | low | FR-95: its query is under the policies' key, so saving a policy or rule asks again; give it a key of its own or a short `staleTime`. It only reads | `alerting.spec.ts`, `alerting-redesign.spec.ts` | open, left out of #753 |
| GT-21 | /alerting/rules/:id, /alerting/rules/:id/edit | L, W | Layout shifts of 0.137 to 0.169 (3 keys) | low | Keep the height of the activity card and of the steps' last line | `frames.spec.ts`, `focus-rings.spec.ts` | open |
| GT-22 | /explore, /explore/saved/:id | L, W | Layout shifts of 0.102 to 0.152 (5 keys): side pane, graph summary, projection step, help footer, graph body | low | SEN-5, FR-92: keep the summary line's and the side pane's place | `layout.spec.ts`, `graph.spec.ts`, `opensearch.spec.ts`, `graph-explorations.spec.ts` | open |
| GT-23 | Panel editor | L, W | The step catalog moves by 0.141 when its key hints appear | low | FR-92 | `graph-algorithms.spec.ts` | open |
| GT-24 | /admin/server/network, updates, backups, plugins, /admin/org/members, /admin/org/teams/:id, /reports/new | L, W | Layout shifts of 0.102 to 0.165 (7 keys) when the cards' data arrives | low | FR-90, SEN-7: a placeholder of the final height | `layout.spec.ts`, `frames.spec.ts`, `a11y.spec.ts`, `plugins.spec.ts` | open |

## What to change in the sentinels

- `POST …/alerting/policies/route` only reads: it belongs in `READ_ONLY_POST_ROUTES`
  (`support/glitches.ts`) once GT-20 is fixed; until then the report keeps it in sight.
- The focus ring check could pause the sentinels while it takes the focus away itself (GT-3, GT-4,
  GT-9), and the header rule's probe while it rebuilds the bug (GT-10): six keys less in each report.
- Long frames need a limit measured on a person's machine before they can say anything (GT-11).
