# Final UI error run before 0.8.9 (2026-12-21)

The last look over every screen before the 0.8.9 release (owner decision of 2026-12-20), done
without a local run: only the approved pictures, the glitch sentinel reports on GitHub and the
open follow-up lists were read. No code was changed; the fixes follow in at most four PRs (end of
this file).

## Sources

- Pictures: `Kalzit-dev/kalzit-visual` at `5d0a57a98477e58409632b600df5c04126140042` (the commit
  pinned in `ui/e2e/visual/baselines.lock` on main after #748). Every screen at 360 px light,
  1280 px light and 3440 px dark; the kit gallery at 360 and 1280 px plus its four theme variants
  at 1280 px; 390 px for the tab rows. The pictures are not committed; the evidence paths name
  them as `S/<width>/<screen>--<theme>.png`, extracted with
  `git show 5d0a57a9:baselines/<width>/<screen>--<theme>.png` from that repository.
- README pictures in `docs/screenshots/` (gallery run of #746, 20 Dec).
- Glitch sentinels: the gate run 50791355745 (#749, #747, #748, green) counted 32 findings on
  Linux (12 not known) and 34 on Windows (16 not known), but uploads `ui/e2e/.output` only on a
  failure, so its `glitches.md` is not on GitHub (FR-80). The findings below come from the
  nearest runs that kept it: run 50780757247 (#748 alone, Linux, 11 not known) and run
  50722384672 (#739, Windows, 15 not known). Their files are `A748/glitches.md` and
  `A739W/glitches.md` in the evidence column.
- Open items: `readme-pictures-ui-followups.md` (RP-1 to RP-13) and the review of #748 (N1, N2)
  in the CI folder's `review-findings/`; the hand-drawn tab rows (`useTabsFit`) and the German
  tab rows.

Not findings: the `···` in About, Updates, Instances, the report preview's size and the SCIM
address is the visual run's placeholder for text that differs by machine (`steadyText`,
`ui/e2e/visual/stage.ts`); the magenta block on the register inbox is a mask. The contact point
edit page shows no Save until something changes (SaveBar, as everywhere else).

Severity: high = something cannot be read or reached, or is plainly broken; medium = visibly
wrong; low = untidy. Each row has a Status: open, or fixed (commit) / not fixed (reason) as the fix PRs land.

## Counts

| Severity | Findings |
|---|---|
| high | 3 |
| medium | 46 |
| low | 48 |
| all | 97 |

Status on 2026-12-22, checked against the fix PRs, the code and the pictures of kalzit-visual at
`705a3983`: 84 fixed, 8 partly, 1 not fixed, 4 no fault. A status names the pull request and its
commit on main; "partly" says what is left and the release it comes in, or that it stays on purpose.
No current picture shows the fixed place of FR-18, FR-50, FR-52, FR-62 (1280 px), FR-68 and FR-69:
their status rests on the code. The README pictures have not been drawn again since.

## Across many screens

| Id | Screens | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-1 | alert-history, alert-rule, alert-rule-history, alert-rules, analyses-trash, app-page, app-unavailable, chat-history, contact-points, dashboard-history, dashboard-trash, dashboards, data-sources, explore, explore-documents, home, import-report, library-panels, notification-policies, playlists, reports, report, report-preview, report-runs, saved-analyses, saved-analysis, saved-analysis-history, silences, new-report-preview | 3440 dark | Lists, tables, empty states and notices outside the settings frame are not capped: they run over about 2350 px, columns drift apart (saved analysis: numbers about 2300 px from their labels), row actions (Play, Change, Delete, End) sit at the far right edge. | medium | Put these pages in the capped page column (`--content-max-width`) the settings column uses, header included. | S/3440/saved-analysis--dark.png, S/3440/playlists--dark.png, S/3440/silences--dark.png, S/3440/home--dark.png, S/3440/library-panels--dark.png | partly: fixed in #752 (10fd4d399); left on purpose: a saved analysis keeps the whole width for its graph or table (review 752-6), so its numbers still stand far from their labels |
| FR-2 | alert-rule-editor, contact-point, dashboard-settings, data-source, grafana-import, notification-policy, report | 3440 dark | The form is capped and left-aligned (about 530-1150 px), but the page header's actions (Active switch, Delete, Send now, More) stay at the far right edge, 1400-2000 px away. | medium | Cap the page header together with its form (one column for header and body). | S/3440/alert-rule-editor--dark.png, S/3440/notification-policy--dark.png, S/3440/report--dark.png | fixed in #752 (10fd4d399) |
| FR-3 | new-alert-rule, new-contact-point, new-notification-policy, new-report | 3440 dark, 1280 light | The SaveBar spans the whole content width with its one action at the far right, far from the form; it floats above the page bottom with page content visible below it. | medium | Cap the SaveBar to the form column and pin it to the bottom edge (`SaveBar`). | S/3440/new-contact-point--dark.png, S/3440/new-alert-rule--dark.png, S/1280/new-alert-rule--light.png | fixed in #752 (10fd4d399) |
| FR-4 | new-data-source-form, data-source-warnings, organization-settings (Quotas), new-panel (title field), ask (composer) | 3440 dark | Single fields stretch far too wide: the connection form and CA textarea about 1060-1420 px (a Port field holding "5432" as wide), the panel title field about 2450 px, the chat composer about 2060 px beside a narrow heading. | medium | Field width from `--size-settings-control` / a form column cap; cap the chat column. | S/3440/new-data-source-form--dark.png, S/3440/data-source-warnings--dark.png, S/3440/new-panel--dark.png, S/3440/ask--dark.png | fixed in #752 (10fd4d399) |
| FR-7 | organizations ("1 organizations"), playlists ("1 entries"), organization-apps ("0 byte"), notification-policies ("1 rules"), data-source ("1 rules, 0 of them firing", "the 1 rules go to") | all | Plurals not handled. | medium | ICU plural (or `One`/`Many` keys) in the catalogs, en and de. | S/1280/organizations--light.png, S/1280/playlists--light.png, S/3440/data-source--dark.png | fixed in #754 (ebe316015) |
| FR-8 | settings-admin-org-alerting, settings-admin-org-graph | all | Every limit field shows the bare word "inherit" as its value (value colour, not placeholder); the AI page says "Like the server" for the same thing. | medium | Empty field with a placeholder from the catalog ("Like the server: 20"), as on the AI page. | S/1280/settings-admin-org-alerting--light.png, S/1280/settings-admin-org-graph--light.png | fixed in #754 (ebe316015) |
| FR-11 | security-settings (locked numbers), server-settings (locked language select), kit-fields | 3440 dark, 1280 night/graphite | Read-only and disabled fields look like editable ones in the dark themes (light shows a grey fill). In the kit, the plain Input has the same grey fill as the disabled one in light. | medium | One disabled/read-only surface token per theme in the Field/Input kit part; plain Input with the TextField surface. | S/3440/security-settings--dark.png, S/1280/kit-fields--light.png, S/1280/kit-fields--night.png | fixed in #753 (7ac48fcc0) |
| FR-13 | audit-log, server-audit-log | all | Entry details show raw keys and unformatted values: `maxWindowMs: 315,360,000,000`, `sizeBytes: 769`, `externalRecipients`, `importedFrom`, `userAgent`, `endsAt/matchers/startsAt`, and the action key `alert_silence` as a heading. | medium | Map detail keys and actions through the catalog and format durations and sizes (audit detail renderer). | S/1280/audit-log--light.png, S/3440/server-audit-log--dark.png | fixed in #754 (ebe316015) for the fields named here; other raw names are SW-9 (0.9.0) |
| FR-14 | share-dialog (panel behind), playlist-playing, dashboard-failed-panels | all | The panel header's alert chip says "No data" on a panel that draws a series (and on one whose query failed). | medium | Check the chip's state source: the rule's state, not the panel's; say "Error" for a failed query. | S/3440/share-dialog--dark.png, S/1280/playlist-playing--light.png | partly: #754 (ebe316015) words the chip as the rule's state ("Rule without data", "Rule error"); left: whether "no data" is the right state there was not checked (754-11, 0.9.0) |
| FR-15 | help-getting-started, help-installation, cors-in-use, import-report | 360 light, 3440 dark | Words and code break mid-token: `setup-` / `token.txt`, `kalzit-<version>-` / `linux-x64.deb`, `/usr/lib/systemd/system/kalz` / `it.service`, `x-request-` / `id`, "Lager Übersi / cht". | medium | Code: `overflow-wrap: normal` and a horizontal scroller; handbook table path column sized to content; table text breaks only between words. | S/360/help-getting-started--light.png, S/3440/help-installation--dark.png, S/360/import-report--light.png | fixed in #751 (1221e7dc0) |
| FR-5 | every Konto and Verwaltung section (account, members, users, sign-in-settings, organization-*, plugins, roles, security-settings, ...) | 3440 dark | The capped section column is centred in the room beside the settings list (`.settings-main { justify-items: center }`), which leaves a band of about 660 px between the list and the section; the page reads as two islands. Deliberate in the 15 Dec layout, listed for the owner to confirm. | low | Owner choice: keep, or centre list and column together as one group. | S/3440/users--dark.png, S/3440/organization-apps--dark.png | fixed in #752 (10fd4d399) by the owner's choice of 2026-12-21: the column stands right beside the list |
| FR-6 | settings list on administration, instances, members, network-settings, organization-plugins, settings-admin-server-map, -quotas, -graph | 1280 light | The settings list scrolls on its own (D4, by design), but the current entry can sit below its fold (Map, Quotas, Graph, Audit log): the page opens with the current section not visible in the list. | low | Scroll the current entry into view when the list mounts (`block: "nearest"`). | S/1280/settings-admin-server-map--light.png, S/1280/members--light.png | fixed in #752 (10fd4d399) |
| FR-9 | home ("09:30 AM"), chart axes on public-snapshot, public-dashboard, panel-editor, playlist-playing ("08:30 AM") vs "9:30 AM" elsewhere | 1280 light | 12-hour times with and without a leading zero on the same screen. | low | One time formatter (regional format) for lists and axis ticks. | S/1280/home--light.png, S/1280/public-snapshot--light.png | fixed in #754 (ebe316015) |
| FR-10 | alert-rule ("Version 1, Olga Owner on 9:30 AM"), notification-policy ("changed by Olga Owner on 9:30 AM") | all | "on" followed by a time with no date. | low | Catalog string with date and time, or "at" for today. | S/1280/alert-rule--light.png, S/1280/notification-policy--light.png | fixed in #754 (ebe316015); that the time is today is still not said (754-5, 0.9.0) |
| FR-12 | shares, my-shares ("Search shares and dashboard"), alert-history, alert-rule-history ("team=warehous"), notification-policies 360 ("severity=critica"), data-source-kinds 360, plugin-catalog 360 | 1280 / 360 light | Search and filter placeholders cut off without an ellipsis. | low | Shorter placeholders in the catalogs (the label already says what to search). | S/1280/shares--light.png, S/1280/alert-history--light.png | fixed in #754 (ebe316015) |

## Phone screens (360 px)

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-16 | registration-requests (Members, Requests card) | 360 light | Approve and Refuse collapse into one box about 18 px wide; their labels lie on top of each other ("Appre" / "Refuse") and Approve starts left of the screen edge. | high | Let the row actions wrap and fill the width (row actions of the requests card; Button `flex: none`). | S/360/registration-requests--light.png | fixed in #751 (1221e7dc0) |
| FR-17 | kit-feedback (SaveBar "one change") | 360 light | Evaluate now, Discard and Save do not fit: "Evaluate now" runs out of its button, Save reaches past the card edge. Any SaveBar with three actions on a phone does the same. | high | SaveBar: extra action into a menu or onto its own row below 48rem. | S/360/kit-feedback--light.png | fixed in #751 (1221e7dc0) |
| FR-18 | alert-rule-editor ("The panel's query changed" notice) | 360 light | "Take over the query" reaches past the notice's right edge and is cut. | high | The notice's action wraps below its text on phones (Notice/Callout). | S/360/alert-rule-editor--light.png | fixed in #751 (1221e7dc0) |
| FR-19 | alert-rule-history | 360 light | The Silence/Edit action bar sits in the middle of the screen (y about 485-545) with empty page below it, not at the bottom edge. | medium | ActionBar fixed to the viewport bottom also on short pages. | S/360/alert-rule-history--light.png | fixed in #751 (1221e7dc0) |
| FR-20 | instances (Servers table) | 360 light | The table is wider than the screen; "State" is cut to "St" and the page scrolls sideways. | medium | Stacked rows below 48rem (as the plugin tables do since #744). | S/360/instances--light.png | fixed in #751 (1221e7dc0) |
| FR-21 | provisioning (Applies table) | 360 light | Table wider than the screen ("Chang", "+1 ~0" cut). | medium | Stacked rows below 48rem. | S/360/provisioning--light.png | fixed in #751 (1221e7dc0) |
| FR-22 | trace-dashboard (trace list) | 360 light | Table wider than its panel; "frontend G..." cut and the second row clipped by an inner scroller. | medium | Hide secondary columns or stack rows in a narrow panel. | S/360/trace-dashboard--light.png | fixed in #751 (1221e7dc0) |
| FR-23 | kit-parts (Tag) | 360 light | Tags (Production, Staging, Archived) grow to the touch height (about 46 px): round blobs instead of pills. | medium | Grow the hit area with a pseudo element, not the visible Tag. | S/360/kit-parts--light.png | fixed in #751 (1221e7dc0) |
| FR-24 | saved-analyses, data-sources (cards) | 360 light | The "Kind" label and its value sit on different lines; the key/value grid is out of step. On data sources the delete icon stands alone on a row. | medium | Align the `dl` rows of the phone cards. | S/360/saved-analyses--light.png, S/360/data-sources--light.png | fixed in #751 (1221e7dc0) |
| FR-25 | alert-rule (Instances card) | 360 light | The inner card touches the outer card's left edge. | medium | Padding of the nested card on phones. | S/360/alert-rule--light.png | fixed in #751 (1221e7dc0) |
| FR-26 | dashboard-editing-with-the-sheet | 360 light | No edit sheet is visible; the picture equals plain editing apart from a grey panel header. Either the sheet does not open at 360 or the screen's ready step misses it. | medium | Check the sheet at 360; fix the sheet or the visual screen's ready step. | S/360/dashboard-editing-with-the-sheet--light.png | no fault: a phone has no edit sheet by design; the picture's ready step checks that since #751 (1221e7dc0) |
| FR-27 | new-notification-policy, notification-policy (Matches row) | 360 light | The remove "x" wraps onto its own line, centred under the stacked Key, operator and Value. | low | Keep "x" beside the Key field in the stacked row. | S/360/new-notification-policy--light.png | fixed in #751 (1221e7dc0) |
| FR-28 | grafana-import (steps) | 360 light | The step row wraps and leaves "4 Done" alone on a second line. | low | Numbers only on phones, or the current step's name only. | S/360/grafana-import--light.png | fixed in #751 (1221e7dc0) |
| FR-29 | trace-waterfall, trace-span-events (Trace ID) | 360 light | The trace id wraps with its last character alone on the next line. | low | Cut with an ellipsis and keep the copy button. | S/360/trace-waterfall--light.png | fixed in #751 (1221e7dc0) |
| FR-30 | trace-panel-editor (query options summary) | 360 light | "Points: Auto (1,000) · Interval:" cut at the edge without an ellipsis. | low | `text-overflow: ellipsis` on the summary. | S/360/trace-panel-editor--light.png | fixed in #751 (1221e7dc0) |
| FR-31 | dashboard-editing (panel header) | 360 light | "Limit 1,000,0..." cut in the panel header. | low | Drop the limit chip from the header below 48rem (it is in the inspector). | S/360/dashboard-editing--light.png | fixed in #751 (1221e7dc0) |
| FR-32 | alert-history | 360 light | Filters with ragged widths ("All rules", the label field). | low | Full-width filter stack below 48rem. | S/360/alert-history--light.png | fixed in #751 (1221e7dc0) |
| FR-33 | data-source | 360 light | The "..." more button alone on its own line. | low | Keep it in the header actions row. | S/360/data-source--light.png | fixed in #751 (1221e7dc0) |
| FR-34 | app-page, saved-analysis | 360 light | Title wraps with "/" at a line end; the "·" separator wraps alone before the source icon (and has no space at 1280: "(top level)·"). | low | Non-breaking separators. | S/360/app-page--light.png, S/360/saved-analysis--light.png | fixed in #751 (1221e7dc0) |
| FR-35 | register, register-inbox | all / 360 light | The domain breaks at its hyphen ("nordlicht-" / "logistik.example"). | low | `white-space: nowrap` on addresses and domains. | S/1280/register--light.png | fixed in #751 (1221e7dc0); since #770 (54a7afbfd) an address longer than its line breaks instead of running out |
| FR-36 | decline-registration | 360 light | A full-screen dialog for a one-line confirmation, mostly empty. | low | Confirmation dialogs stay a bottom sheet of their own height on phones. | S/360/decline-registration--light.png | fixed in #751 (1221e7dc0) |

## Alerting

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-37 | new-notification-policy, notification-policy (section 4) | all | The section title is the raw lowercase "continue", while the others are headings ("Matches", "Contact points"). | medium | Catalog heading ("Continue with further policies"). | S/3440/new-notification-policy--dark.png | fixed in #754 (ebe316015) |
| FR-38 | contact-point | all | A lone lowercase "set" beside "Renew secret". | low | A "Set" badge from the catalog, or "A secret is set". | S/3440/contact-point--dark.png | fixed in #754 (ebe316015) |
| FR-39 | contact-point | 360 vs 1280 | Kind is a disabled select at 360 but a segmented control at 1280 and 3440 where the other kinds look clickable. | low | Show the fixed kind as text with the hint at every width. | S/1280/contact-point--light.png | fixed in #754 (ebe316015) |
| FR-40 | notification-policy | 1280 light | "Way: Standard  › Lager" has a double space; the Name hint wraps under a 175 px field. | low | Trim the separator; hint over the card's width. | S/1280/notification-policy--light.png | fixed in #754 (ebe316015) |
| FR-41 | contact-points | 360 light | "Test" is a borderless text button that does not read as a button. | low | Secondary button. | S/360/contact-points--light.png | fixed in #754 (ebe316015) |
| FR-42 | alert-rule (RP-3) | 1280 light | The Labels column wraps "the / rule"; preview with 0 series. | low | Wider labels column; check the demo data of the rule. | S/1280/alert-rule--light.png, docs/screenshots/alerting-rule-editor-light.png | fixed in #754 (ebe316015) |

## Reports

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-43 | report, reports | all | "Next run" disagrees with the schedule: the header says Thu 06/19 11:30, the list Thu 06/19 09:30, the schedule is Mon/Wed/Fri 07:00 Europe/Berlin and "Next runs" starts Fri 06/20 07:00. | medium | One server-side next-run value for header, list and "Next runs" (time zone of the schedule). | S/1280/report--light.png, S/1280/reports--light.png | fixed in #754 (ebe316015); the pictures still show 06/19, a value the visual run sets itself (`HELD` in `ui/e2e/visual/stage.ts`) |
| FR-44 | report-preview (RP-11) | 1280, 3440 | The large PDF area on the left is empty: no page, no state. | medium | Show the rendered page, or a loading/failed state. | S/1280/report-preview--light.png | fixed for 0.9.0: #832 serves the PDF from an address of its own, which Safari 27.2 shows (run 52282443318); before, #753 (7ac48fcc0) and #770 (54a7afbfd) said above the frame when the browser may show no PDF |
| FR-45 | new-report-preview | 1280 light | "Nothing to show yet. Pick a dashboard" although the form has "Übersicht" chosen. | medium | Pass the draft to the preview. | S/1280/new-report-preview--light.png, S/1280/new-report--light.png | no fault: the picture opens the preview without a draft; a test in #753 (7ac48fcc0) shows that the editor passes the chosen dashboard |
| FR-46 | report-runs | all | The empty state repeats its title in its body ("No run yet." / "No run yet. The next one: ..."). | low | Body text without the title. | S/1280/report-runs--light.png | fixed in #754 (ebe316015) |

## Dashboards, panels and Explore

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-47 | dashboard-failed-panels | 1280, 360 light | The error popover and the panel's own error both say "The query failed" with Try again and Inspect twice; the popover covers the inline text ("The...he" visible). | medium | One error surface per panel. | S/1280/dashboard-failed-panels--light.png | partly: since #754 (ebe316015) Try again and Inspect show once; left: the opened details still lie over the panel's own text (0.9.1) |
| FR-48 | new-panel | all | The title field shows "New panel" next to a grey "Untitled panel" and has a heavy dark outline without focus. | medium | Value or placeholder, quiet border, focus ring only on `:focus-visible`. | S/1280/new-panel--light.png | fixed in #753 (7ac48fcc0) |
| FR-49 | playlist-playing | 1280, 3440 | The panel's top edge is hidden under the kiosk toolbar. | medium | Top offset below the toolbar. | S/1280/playlist-playing--light.png | fixed in #752 (10fd4d399) |
| FR-50 | dashboard-documents (RP-2) | 1440 dark | "Most common values" is cut mid-row at the panel's bottom; the Outliers column is cut on the right; "Find paths" label wraps. | medium | The documents field panel scrolls its body or grows; table fits its pane. | docs/screenshots/dashboard-documents-dark.png | fixed in #753 (7ac48fcc0) ("Find paths", Outliers); "Most common values" is no fault, it scrolls inside its panel |
| FR-51 | graph explorer, graph panels (RP-6) | 1440 dark | The node inspector card covers part of the graph and is cut at the bottom ("Component" half visible). | medium | Inspector scrolls inside its own height; canvas leaves room for it. | docs/screenshots/graph-explorer-dark.png | no fault: the details have a column of their own beside the canvas and scroll inside it (checked for #753 and #767 (6bec371fc)) |
| FR-57 | ask | 1280 light | "No chats yet" is cut at the bottom of the context panel, which scrolls inside the page; "ALLOWED SOURCES 0 OF 5" uppercases the count. | medium | Panel grows with the page; count outside the uppercase label. | S/1280/ask--light.png | fixed in #752 (10fd4d399) |
| FR-52 | graph path (RP-7) | dark | Path steps wrap in a ragged flow; the tiny arrows stand above the edge labels. | low | One step per line (node, edge, node) or a two-column list. | docs/screenshots/graph-path-dark.png | fixed in #753 (7ac48fcc0) |
| FR-53 | explore-graph | 3440 dark, 1280 light | Fit puts nodes into the extreme corners ("Grace" touches the legend); at 1280 the toolbar wraps with a stray divider at the start of row 2. | low | Fit padding for the Sigma camera; no divider at a row start. | S/3440/explore-graph--dark.png, S/1280/explore-graph--light.png | fixed in #752 (10fd4d399) (divider) and #767 (6bec371fc) (room that grows with the panel) |
| FR-54 | explore-result | 3440 dark | The lowest y label "143" is cut and runs into the x labels. | low | Chart inner padding at the bottom. | S/3440/explore-result--dark.png | fixed in #752 (10fd4d399) |
| FR-55 | dashboard-time-picker | 1280 light | The popover spills left over the sidebar; the From calendar button looks pressed while To does not. | low | Keep the popover inside the main area; same state for both buttons. | S/1280/dashboard-time-picker--light.png | fixed in #752 (10fd4d399); the pressed calendar button is no fault, it shows which end the calendar sets |
| FR-56 | explore-documents | 1280 light | The document count shows twice ("12 documents" in the bar and in the result). | low | One count. | S/1280/explore-documents--light.png | fixed in #754 (ebe316015) |
| FR-58 | dashboard | 1280 light | A large empty band between the x axis and the legend inside the panel. | low | Legend directly under the plot. | S/1280/dashboard--light.png | fixed in #752 (10fd4d399) |
| FR-59 | dashboard-menu | all | "Pin to sidebar" and "Reports of this dashboard" have no icon, the other items have one. | low | Icons from the set. | S/1280/dashboard-menu--light.png | fixed in #754 (ebe316015) |

## Traces

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-60 | trace-waterfall, trace-span-events, trace-panel-editor, trace-dashboard | 360, 1280 light | "Expand all" ends the filter row and "Collapse all" wraps alone onto the next line. | medium | Both in one group that wraps as a unit. | S/1280/trace-waterfall--light.png, S/1280/trace-panel-editor--light.png | fixed in #753 (7ac48fcc0) |
| FR-61 | trace-search, trace-dashboard ("Duration per trace over time") | all | The scatter has no time or duration ticks: only grid lines and dots. | medium | Draw both axes. | S/1280/trace-search--light.png | fixed in #753 (7ac48fcc0) |
| FR-62 | trace-search | 1280 light | The results table is cut on the right ("Stat"). | medium | Narrower Service and operation column or a visible scroller. | S/1280/trace-search--light.png | fixed in #753 (7ac48fcc0) |
| FR-63 | trace overview strip (waterfall, span events, dashboard, panel editor) | all | The span bars fill only the top 8-10 px of the overview; at 360 in the panel editor the strip is cut by the preview's bottom. | medium | Scale overview rows to the strip height. | S/3440/trace-waterfall--dark.png, S/360/trace-panel-editor--light.png | fixed in #753 (7ac48fcc0) |

## Verwaltung and Konto

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-64 | usage | all | The page is under Organization but the list has no Usage entry: at 360 the select says "Members", at 1280 nothing is current. A fifth card ("Query cache hits") sits alone on a second row at 1280. | medium | Usage entry in the org list (or route mapping); auto-fit card grid. | S/360/usage--light.png, S/1280/usage--light.png | fixed in #752 (10fd4d399) |
| FR-65 | plugin-catalog, plugin-trust, plugin-page | all | Counts contradict the content: tab "Installed 0" while cards say Installed; catalog says 1.0.0 installed, the plugin page 1.2.0; "0 keys" with one key listed. | medium | Counts from the same query as the lists; check `plugins.tab.keys` count. | S/1280/plugin-catalog--light.png, S/1280/plugin-trust--light.png | fixed in #754 (ebe316015) |
| FR-66 | organization-settings | 1280, 3440 | In Quotas each label sits tight against the field above it; "Delete organization..." is a full-width red bar at 3440. | medium | Field gap; normal-size danger button. | S/3440/organization-settings--dark.png | fixed in #752 (10fd4d399) |
| FR-69 | data-sources drawer (RP-1) | 1440 light | The badge "Plugin · Example Data GmbH" runs under "not shared" in the next column; the "Changed" column is cut by the drawer; one Status row shows "72 ms" a row below its bar. | medium | Badge cut to its column; table yields to the drawer. | docs/screenshots/data-source-details-light.png | fixed in #753 (7ac48fcc0); beside the open drawer the table scrolls in its own frame by design |
| FR-79 | grafana-import | all | The page title has a hard dark rectangle: the focus ring of a heading focused by code, shown without keyboard use (rule: focus only on `:focus-visible`). | medium | No outline on a heading focused by code (`tabindex="-1"`), or focus the region instead. | S/1280/grafana-import--light.png, S/3440/grafana-import--dark.png | fixed in #753 (7ac48fcc0) |
| FR-67 | plugin-page (RP-5) | all | Two date formats on one page: "Installed Oct 12, 2026" and "Started 10/15/26, 7:00:00 AM". | low | The regional date-time formatter for "Started". | S/1280/plugin-page--light.png, docs/screenshots/plugin-details.png | fixed in #754 (ebe316015) |
| FR-68 | sign-in-settings (RP-4) | 1440 light | Provider addresses and "last sign-in" wrap onto 3-4 lines in the providers table. | low | Address cut with an ellipsis and full text in a tooltip; last sign-in on one line. | docs/screenshots/sign-in-providers.png | fixed in #754 (ebe316015) |
| FR-70 | backups-in-use | 1280 light | The Kind column shows raw "manual" / "scheduled"; header buttons below the title here, beside it on the target form. | low | Catalog labels; one header pattern. | S/1280/backups-in-use--light.png | fixed in #754 (ebe316015) (labels) and #767 (6bec371fc) (header) |
| FR-71 | outbound-connections | all | "No proxy" in monospace; values out of line where Edit shifts one; the intro is said twice (subtitle and paragraph). | low | Plain text value, fixed action column, one intro. | S/1280/outbound-connections--light.png | fixed in #754 (ebe316015) |
| FR-72 | account, general-settings (regional format) | 1280, 3440 | The select is cut: "Default (Like the browser (12/0...". | low | Shorter option labels. | S/1280/account--light.png | fixed in #754 (ebe316015) |
| FR-73 | settings-admin-server-registration | 360, 1280 | "What it needs:" lists three requirements as one sentence with capitals after semicolons. | low | A short list. | S/1280/settings-admin-server-registration--light.png | fixed in #754 (ebe316015) |
| FR-74 | settings-admin-server-graph, settings-admin-org-graph | 1280, 3440 | Fields with an "MB" suffix sit about 25 px left of the other fields. | low | Unit inside the field, or a reserved suffix slot on every row. | S/1280/settings-admin-server-graph--light.png | fixed in #753 (7ac48fcc0) |
| FR-75 | administration (Members), roles, organizations, team, service-accounts | 1280 light / 3440 dark | Small misalignments: the "Server admin" badge drops under the name; the custom role's count is out of line; the filter row wraps with Sort alone; "None (the organization's start p..." cut; help says "Create a new token" where the button says "Create token". | low | Badge inline; fixed count column; filters in one grid; shorter option; same wording. | S/1280/administration--light.png, S/1280/roles--light.png, S/3440/team--dark.png | fixed in #754 (ebe316015) (texts) and #767 (6bec371fc) (badge, counts, filters) |
| FR-76 | updates, app-plugin-page | 3440 dark | Cards of unequal height leave blank areas ("Kalzit is up to date" about 170 px empty). | low | Grid rows follow their content, or stretch both. | S/3440/updates--dark.png | partly: plugin cards fixed in #752 (10fd4d399); left on purpose: the update cards keep their own height, stretched they stood mostly empty |
| FR-77 | settings-search | all | For "sqlite" the list shows unrelated entries ("Maximum rows per query", "best 8 of 21"); at 3440 dark the list barely stands out from the settings list. | low | Show only matches; raised surface and border for the list. | S/1280/settings-search--light.png | fixed in #752 (10fd4d399) |
| FR-78 | decline-registration, chat-history, app-unavailable, setup wizard | all | Wording and pattern slips: title "Decline", button "Refuse"; chat history's empty state repeats the subtitle; "App unavailable" has no way back; Next is full width on step 1 and small on steps 2-3; the Dark theme tile is almost invisible on dark. | low | One word for the action; own empty text; "Back to Start" action; one wizard button pattern; border on the tile. | S/1280/decline-registration--light.png, S/1280/setup-2-account--light.png, S/3440/setup-3-organization--dark.png | fixed in #754 (ebe316015) |

## Kit gallery

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-81 | kit-misc (CutText) | 360, 1280 | The CutText demo wraps to four lines instead of one line with an ellipsis. | medium | `white-space: nowrap; overflow: hidden` and `min-width: 0` on its flex parent. | S/1280/kit-misc--light.png | fixed in #753 (7ac48fcc0) |
| FR-82 | kit-menus, kit-layout (Menu, inline) | 1280, 360 | The inline menu leaves about 100 px of empty height above it (1280) or below it (360). | medium | No fixed height on the inline Menu's frame. | S/1280/kit-menus--light.png, S/360/kit-menus--light.png | fixed in #753 (7ac48fcc0) |
| FR-83 | kit-data (CardGrid, FigureTiles) | 1280, all themes | Both stack in one column at 1280. | medium | Auto-fill grid columns. | S/1280/kit-data--light.png | fixed in #753 (7ac48fcc0) |
| FR-84 | kit-layout (Splitter) | 360, 1280 | No visible divider or handle between List and Details. | medium | A neutral handle line. | S/1280/kit-layout--light.png | fixed in #753 (7ac48fcc0) |
| FR-85 | kit-menus-toolbar-menu-open, kit-overlays-popover-open | 1280 | Menu and popover open 24-32 px left of their trigger. | low | Anchor to the trigger's start edge (check the page padding offset). | S/1280/kit-menus-toolbar-menu-open--light.png, S/1280/kit-overlays-popover-open--light.png | fixed in #753 (7ac48fcc0) |
| FR-86 | kit-buttons | 1280, all themes | Disabled Secondary and Ghost barely differ from enabled; Link sits about 2 px above the row's baseline. | low | Disabled token with lower contrast; align Link's box. | S/1280/kit-buttons--night.png, S/1280/kit-buttons--light.png | fixed in #753 (7ac48fcc0) |
| FR-87 | kit-data, kit-data-row-hover, kit-choices, kit-overlays-dialog-open | 1280 | Row description right-aligned instead of under the title; hover tint equals the "found row" tint; label says "off, on, disabled" over four switches; the form dialog has a footer Cancel beside the title X (one Close per dialog). | low | Description under the title; lighter hover token; demo label; drop Cancel. | S/1280/kit-data--light.png, S/1280/kit-overlays-dialog-open--light.png | fixed in #753 (7ac48fcc0) (description, label, footer) and #767 (6bec371fc) (tint of a found row) |

## Glitch sentinels (not known)

| Id | Page | Run | What | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-80 | CI | 50791355745 | The green gate keeps no `glitches.md` (the e2e output is uploaded only on failure), so its 12 and 16 not-known findings cannot be read on GitHub. | medium | Upload `ui/e2e/.output/glitches.md` (and `.json`) on every run, small artifact, short retention. | run 50791355745 log, step "Run npm run e2e" | fixed in #753 (7ac48fcc0) |
| FR-88 | /admin/server/about | Linux, Windows | Layout shift 0.292 without input: the install card and its list move after load (4 tests, 360 and 1280, light and dark). | medium | Reserve the cards' height until build and update state arrive. | A748/glitches.md | partly: #753 (7ac48fcc0) and #767 (6bec371fc) fixed it for the server admin; left: as a viewer at 360 px on Windows 0.132 once, the release notes are taller than their placeholder; fixed in #805 |
| FR-89 | /admin/server/organizations/:id | Linux, Windows | Layout shift 0.38: the section, its tab row (`tabs-fit` / `tabs-select`) and the header actions move after load. | medium | Render the tab row's place before the data; measure once. | A748/glitches.md, A739W/glitches.md | no fault: the test itself puts the header style from before #511 back; declared there in #767 (6bec371fc) |
| FR-91 | /dashboards/:id (graph held) | Linux, Windows | Layout shift 0.184: crumbs, held-graph canvas and its search move (3 tests, phone glitch rules among them). | medium | Fixed bar height for the held graph's bar. | A748/glitches.md | fixed in #767 (6bec371fc) |
| FR-93 | /dashboards/:id, /explore, /explore/saved/:id | Linux, Windows | Long frames: 3063 ms (DIV#root.onclick) and 2744 ms (MessagePort.onmessage) while PageRank and path finding run, 284-637 ms elsewhere. The graph algorithms block the main thread. | medium | Run the algorithm in the worker (or chunks) and post the result; follow-up of PERF findings for 0.9. | A748/glitches.md | not fixed, 0.9.0: no algorithm runs in the browser, the time goes into drawing after the answer (found in #753). Profiled and fixed in part, see ../performance/graph-drawing-090.md (GD-5 moved to a later release, decided 2026-12-28) |
| FR-90 | /admin/org/members, /admin/server/updates | Linux, Windows | Layout shift 0.114 (members card, German run) and 0.122 (updates card). | low | Skeleton of the final height. | A748/glitches.md, A739W/glitches.md | fixed in #767 (6bec371fc) |
| FR-92 | /dashboards/:id/panels/shop/edit, /explore/saved/:id | Linux, Windows | Layout shift 0.141 of the step catalog dialog (`kbd` keys appear late); 0.102 of the graph body when an exploration reopens. | low | Keys hint with reserved width; graph summary height reserved. | A748/glitches.md, A739W/glitches.md | partly: #767 (6bec371fc) fixed the step catalog and the reopened exploration; left: a replay slower than one second still moves the graph (0.9.1) |
| FR-94 | /dashboards/:id (Add pane) | Windows | Focus falls to the page after an entry of the Add pane is chosen. | low | Move focus to the new panel or back to Add. | A739W/glitches.md | fixed in #753 (7ac48fcc0) |
| FR-95 | /alerting (policies) | Linux, Windows | `POST /api/orgs/:id/alerting/policies/route` sent twice within 0.5-1 s with the same body. | low | Debounce the route preview, or one query key. | A748/glitches.md | fixed in #767 (6bec371fc) |

RP-12 (layout shift 0.169 on `/alerting/rules/:id/edit`) was not seen in either kept run: closed
as not reproduced. It came back: up to 0.169 on Linux and Windows in run 51072454806; fixed for
0.9.0 in #805.

## Open items from earlier lists

| Item | State |
|---|---|
| RP-1 | fixed, FR-69 |
| RP-2 | fixed, FR-50 |
| RP-3 | fixed, FR-42 |
| RP-4 | fixed, FR-68 |
| RP-5 | fixed, FR-67 |
| RP-6 | no fault, FR-51 |
| RP-7 | fixed, FR-52 |
| RP-8 | fixed: `security.signIns.adminShowNamed` is gone from the catalogs on main |
| RP-9 | fixed: CLAUDE.md says about 100 `@smoke` flows; no "30" left in `docs/quality/sweep-088/plan.md` or `docs/process.md` |
| RP-10 | fixed in #748 (padded card titles on the content's edge) |
| RP-11 | the repeated mail notice fixed in #748; the empty PDF area is FR-44 (fixed for 0.9.0 in #832) |
| RP-12 | fixed in #805 (see above) |
| RP-13 | fixed as FR-96; it was: "Instanzen" bare in `jira.contact.dedup` and `admin.settings.alerting.max_instances_per_rule.label` / `max_active_groups_per_org.description` (de); listed as FR-96 |
| #748 N1, N2 | fixed in #753 (7ac48fcc0); the stale exception in `ui/e2e/support/phoneClean.ts` is gone, and the margin rules in `alerting.css` and `reports.css` now cover the collapsed tab row too |

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-96 | Jira contact point, alerting limits (de) | all | "Instanzen" without "Alert-" where alerting says "Alert-Instanz" (RP-13). | low | "Alert-Instanzen" in the three German strings. | `ui/src/i18n/de/jira.json:114`, `ui/src/i18n/de/start/admin.json:525,538` | fixed in #754 (ebe316015) |

## Hand-drawn tab rows and German

The hand-drawn rows using `useTabsFit` (plugins, plugin details, sign-in settings, span detail,
data source drawer, and the two share dialogs) were checked in the pictures at 360, 390, 1280 and
3440 px: on a phone each becomes a full-width select where it does not fit, nothing is cut, and
the selected tab is a neutral tint with weight (no accent line). Closed.

The German rows were never measured: the visual run is English only (`screen.ready(tab, seed,
"en")` in `ui/e2e/visual/screens.visual.ts:78`). From the catalogs, the German labels are longer
by 12 % (sign-in), 25 % (span detail), 11 % (plugins), 15 % (drawer) and 51 % (plugin details:
"Übersicht, Manifest-Datei, Berechtigungen, Protokoll, Genutzt in"). On a phone this only
collapses earlier into the select (by measuring, not by language). On wider windows the rows
wrap (`.tabs { flex-wrap: wrap }` from 48rem): the plugin details row is the one likely to wrap
onto a second line in the 48-60rem range beside the sidebar.

| Id | Screen | Width, theme | What is wrong | Sev. | Proposed fix | Evidence | Status |
|---|---|---|---|---|---|---|---|
| FR-97 | plugin page (and every tab row) in German | 48-60rem, both | No German picture of any tab row exists; the plugin details row (51 % longer) probably wraps onto two lines between 768 and 960 px. | low | A German variant of the tab-row screens (plugin-page, sign-in-settings, trace-span-events) at 390 and 900 px in the visual run, or the glitch rule `controls-wrap` in German; shorten "Manifest-Datei" to "Manifest". | `ui/src/i18n/de/plugins.json:377-381`, `ui/e2e/visual/screens.visual.ts:78` | partly: shorter German labels in #754 (ebe316015), German pictures at 390 and 1280 px in #753 (7ac48fcc0); left: no picture between 768 and 960 px, where the row may wrap; pictures, and a fix if it wraps badly, in 0.9.0 |

## Proposed fix PRs (at most four)

1. `fix/phone-overflow-089`: the high and phone findings. FR-16, FR-17, FR-18, FR-19, FR-20,
   FR-21, FR-22, FR-23, FR-24, FR-25, FR-26, FR-27, FR-28, FR-29, FR-30, FR-31, FR-32, FR-33,
   FR-34, FR-35, FR-36, FR-15. Likely files: `features/admin/members` (requests card),
   `components/SaveBar.*`, `components/Notice.*`/`notice.css`, `components/ActionBar.*`,
   `features/admin/instances`, `features/provisioning`, `panels/trace/TraceList*`,
   `components/Tag.*`, saved analyses and data source cards, alert rule overview, policy
   matcher row, `features/import` steps, `panels/trace/TraceHeader*`, handbook `hb-*.css`,
   `features/admin/cors`.
2. `ux/ultrawide-caps-089`: page widths and layout. FR-1, FR-2, FR-3, FR-4, FR-5 (after the
   owner's choice), FR-6, FR-49, FR-53, FR-54, FR-55, FR-57, FR-58, FR-64, FR-66, FR-76, FR-77.
   Likely files: the page layout component and `page.css`, `PageHeader`, `SaveBar` width,
   `features/settings/settings.css` (`.settings-main`, nav scroll), `features/ask`,
   `features/playlists/Player*`, usage nav entry in the settings list, organization settings.
3. `fix/texts-formats-089`: words, numbers and data shown. FR-7, FR-8, FR-9, FR-10, FR-12,
   FR-13, FR-14, FR-37, FR-38, FR-39, FR-40, FR-41, FR-42, FR-43, FR-46, FR-47, FR-56, FR-59,
   FR-65, FR-67, FR-68, FR-70, FR-71, FR-72, FR-73, FR-75, FR-78, FR-96, FR-97 (shorter German
   label). Likely files: `ui/src/i18n/{en,de}/*.json` (plurals, alerting, admin, plugins, audit),
   the shared date and time formatter, the audit detail renderer, the panel header alert chip,
   `features/reports` next run (with its server value in `server/src/reports`), plugin counts.
4. `fix/kit-trace-graph-089`: kit parts, traces, graph and sentinels. FR-11, FR-44, FR-45,
   FR-48, FR-50, FR-51, FR-52, FR-60, FR-61, FR-62, FR-63, FR-69, FR-74, FR-79, FR-80, FR-81 to
   FR-95, plus #748 N1/N2 and the German tab-row pictures of FR-97. Likely files:
   `components/{Input,Field,Button,CutText,Menu,Popover,Splitter,Row,CardGrid,FigureTile}.*`
   and their CSS, `panels/trace/*`, `panels/documents/*`, graph inspector and path list,
   `features/reports/Preview*`, `features/import` heading focus, `features/admin/about`,
   organization detail tabs, held graph bar, graph algorithm worker, `.github/workflows/ci.yml`
   (artifact upload, runs locally per `tools/local-ci` rules), `ui/e2e/visual/screens*.ts`.
