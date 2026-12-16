# Glitch sweep 2026-12-15

The glitch rules of `ui/e2e/support/glitch-rules.ts` (owner decision of 2026-12-15) run by `ui/e2e/glitch-rules.spec.ts` over every page of the sweep's list and the opened states of `ui/e2e/support/glitch-states.ts`, at 360, 900, 1280, 1500 and 2560 px, light and dark, with each page's menus, pickers and popovers opened at 360 and 1280 px. Every row below is on `ui/e2e/glitch-rules.known.json` (by page and width, reason = the row's id), so the gate passes today and fails on any new glitch; a fix removes its entries. Pictures (the found elements outlined in magenta) are in `C:/Users/klein/kz-ci/glitch-sweep/shots/`.

One row per rule and element; it names the pages, the opened states, the widths and the themes
it shows on (a fix of the element fixes the row).
Severity: high = the owner saw it, or overlap and outside-frame (something cannot be read or
reached); medium = visibly wrong; low = untidy.

## Counts

| Rule | Findings (page, state, width, theme) | Rows |
|---|---|---|
| overlap | 0 | 0 |
| outside-frame | 12 | 1 |
| text-clipped | 0 | 0 |
| ring-partial | 428 | 11 |
| scroll-in-scroll | 670 | 11 |
| double-frame | 112 | 2 |
| stray-close | 10 | 1 |
| pane-too-tall | 70 | 2 |
| edge-misaligned | 2169 | 15 |
| controls-wrap | 48 | 8 |
| all | 3519 | 51 |

## The owner's cases of 2026-12-15

- the dashboard Add pane's search: ring on the input only, icon and frame outside: GS-27 (ring-partial).
- the graph canvas' "Most important nodes" chip in an extra box: GS-12 (double-frame), GS-15 (ring-partial).
- the "Most important nodes" pane (height, edges, wrapping, Close): GS-11 (controls-wrap), GS-13 (edge-misaligned), GS-14 (pane-too-tall), GS-16 (stray-close).

## Reading the rows

- `scroll-in-scroll` against "the page": the document itself scrolls behind the app's own scrolling main area (or behind an open popup), so a wheel moves two things.
- `edge-misaligned` and `controls-wrap` are low: untidy, never broken. The two largest rows (the sidebar's Pin button against the Pinned heading, the settings list's links against their group headings) repeat on every page: one fix each.
- Rules with no rows (overlap, clipped text) found nothing on main once visually hidden elements (skip links, table heads for screen readers) and layered cards were left out; they now guard against new cases.
- Help tips are left out of the rules (they show by what the shared test account has seen, so they differ from run to run). The sweep saw one there: at 360 px the Explore tip's buttons wrap under its text and start 15 px left of it.

## Fix batches

| Batch | Area | Rows | High | Medium | Low |
|---|---|---|---|---|---|
| FB-1 | Alerting | GS-1 to GS-2 (2) | 0 | 1 | 1 |
| FB-2 | Dashboards and panels | GS-3 to GS-6 (4) | 0 | 2 | 2 |
| FB-3 | Data sources and Explore | GS-7 to GS-10 (4) | 0 | 0 | 4 |
| FB-4 | Graph canvas | GS-11 to GS-16 (6) | 6 | 0 | 0 |
| FB-5 | Plugins and apps | GS-17 to GS-19 (3) | 0 | 1 | 2 |
| FB-6 | Reports | GS-20 to GS-20 (1) | 0 | 1 | 0 |
| FB-7 | Shared: shell and kit components | GS-21 to GS-36 (16) | 1 | 11 | 4 |
| FB-8 | Shell and Start | GS-37 to GS-38 (2) | 0 | 1 | 1 |
| FB-9 | Traces | GS-39 to GS-45 (7) | 0 | 3 | 4 |
| FB-10 | Verwaltung (organization) | GS-46 to GS-46 (1) | 0 | 1 | 0 |
| FB-11 | Verwaltung (server) | GS-47 to GS-51 (5) | 1 | 0 | 4 |

## FB-1: Alerting

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-1 | alert history; alert rules; contact points; notification policies; and 1 more; also opened "Actions for “Bereitschaft Lager mxpxw7f4"; opened "Actions for “Standard”"; opened "Actions for “Umsatz der Region Nord zu h"; and 11 more | 360, 900, 1280, 1500, 2560; light, dark | edge-misaligned | `div.shell__content > div.page`: a.tabs__tab starts 5 px left of the text p.alert-card.alert-pad | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/alert-history--360-light.png` | not fixed; FB-1 |
| GS-2 | alert rules; also opened "Instances of “Umsatz der Region Nord zu " | 360, 900, 1280, 1500, 2560; light | ring-partial | `label.alert-search > input.input`: the focus ring leaves out svg.icon beside it: left (20 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/alert-rules--360-light.png` | not fixed; FB-1 |

## FB-2: Dashboards and panels

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-3 | dashboard menu | 360; dark | edge-misaligned | `main.shell__main > div.menu.toolbar-menu__list`: button.menu__item starts 8 px left of the text div.menu__label | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/dashboard-menu--360-dark.png` | not fixed; FB-2 |
| GS-4 | dashboard add pane | 900, 1280, 1500, 2560; light, dark | edge-misaligned | `section.dash-add > div.dash-add__group`: button.dash-add__entry starts 8 px right of the text p.dash-add__heading | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/dashboard-add-pane--900-light.png` | not fixed; FB-2 |
| GS-5 | dashboard; dashboard editing; dashboard menu; dashboard time picker; and 3 more; also opened "Share" | 360, 900, 1280, 1500, 2560; light | ring-partial | `div.variables__item > button.select`: the focus ring leaves out part of the field section.variables > div.variables__item: left (62.8 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/dashboard-editing--360-light.png` | not fixed; FB-2 |
| GS-6 | dashboards | 360, 900, 1280, 1500, 2560; light | ring-partial | `span.dashboard-row__title > a.dashboard-row__link`: the focus ring leaves out svg.icon beside it: left (24 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/dashboards--360-light.png` | not fixed; FB-2 |

## FB-3: Data sources and Explore

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-7 | ask; opened "Dashboard as context" | 360; light, dark | controls-wrap | `li > button.ask-suggestion`: a short label on 2 lines | low | Keep short labels on one line and give the group room (or stack it as a list on narrow panes) | `C:/Users/klein/kz-ci/glitch-sweep/shots/ask--360-light--opened-dashboard-as-context.png` | not fixed; FB-3 |
| GS-8 | explore; also opened "New" | 900, 1280; light, dark | controls-wrap | `section.help-start > div.help-start__footer`: 3 buttons on 2 lines | low | Keep short labels on one line and give the group room (or stack it as a list on narrow panes) | `C:/Users/klein/kz-ci/glitch-sweep/shots/explore--900-light.png` | not fixed; FB-3 |
| GS-9 | saved analysis; also opened "OOOlga Ownerowner@kalzit.testAccount"; opened "Open navigation" | 360; light, dark | edge-misaligned | `div.explore > div.explore__toolbar`: button.button.button--ghost starts 9 px right of the text span.explore-saved__ago | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/saved-analysis--360-light.png` | not fixed; FB-3 |
| GS-10 | explore; also opened "Add step"; opened "Help"; opened "Lagerbestand mxpxw7i7ldbhTempo Produktio"; and 5 more | 360, 900, 1280, 1500, 2560; light, dark | edge-misaligned | `div.explore__main > section.help-start`: button.button.button--ghost starts 9 px right of the text h2.help-start__title | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/explore--360-light.png` | not fixed; FB-3 |

## FB-4: Graph canvas

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-11 | graph most important nodes | 900, 1280, 1500, 2560; light, dark | controls-wrap | `section.graph__details.graph-quick__sheet > div.graph-quick__measures`: 3 buttons on 2 lines | high | Keep short labels on one line and give the group room (or stack it as a list on narrow panes) | `C:/Users/klein/kz-ci/glitch-sweep/shots/graph-most-important-nodes--900-light.png` | not fixed; FB-4 |
| GS-12 | graph canvas; graph most important nodes | 360, 900, 1280, 1500, 2560; light, dark | double-frame | `div.graph-quick > button.button.button--ghost`: sits alone in the framed box div.graph-canvas__middle > div.graph-quick, only a little larger, uneven (room left 8 px, right 8 px, top 2 px, bottom 2 px) | high | Drop the box's frame (or the control's), or give the box even room; a lone control needs no second frame | `C:/Users/klein/kz-ci/glitch-sweep/shots/graph-canvas--360-light.png` | not fixed; FB-4 |
| GS-13 | graph most important nodes | 360, 900, 1280, 1500, 2560; light, dark | edge-misaligned | `div.graph__body > section.graph__details.graph-quick__sheet`: button.button.button--ghost starts 9 px right of the text h3.graph-quick__title | high | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/graph-most-important-nodes--360-light.png` | not fixed; FB-4 |
| GS-14 | graph most important nodes | 360, 900, 1280, 1500, 2560; light, dark | pane-too-tall | `div.graph__body > section.graph__details.graph-quick__sheet`: 707.5 px high, the lowest 352 px empty (50 %) | high | Let the pane take its content's height (`align-self: start`, no stretch), or mark it `data-layout-fill` with the reason it fills | `C:/Users/klein/kz-ci/glitch-sweep/shots/graph-most-important-nodes--360-light.png` | not fixed; FB-4 |
| GS-15 | graph canvas; graph most important nodes | 360, 900, 1280, 1500, 2560; light | ring-partial | `div.graph-quick > button.button.button--ghost`: the focus ring leaves out part of the field div.graph-canvas__middle > div.graph-quick: left (5 px), right (5 px) | high | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/graph-canvas--360-light.png` | not fixed; FB-4 |
| GS-16 | graph most important nodes | 360, 900, 1280, 1500, 2560; light, dark | stray-close | `div.graph-quick__actions > button.button.button--ghost`: a Close below the title of div.graph__body > section.graph__details.graph-quick__sheet; the title has no X | high | Move Close into the title as the X (one Close per dialog, owner decision of 2026-12-04); keep only real actions in the footer | `C:/Users/klein/kz-ci/glitch-sweep/shots/graph-most-important-nodes--360-light.png` | not fixed; FB-4 |

## FB-5: Plugins and apps

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-17 | plugin catalog; plugin trust; plugins | 900; light, dark | controls-wrap | `div.plugins__bar > div.tabs`: 3 buttons on 2 lines | low | Keep short labels on one line and give the group room (or stack it as a list on narrow panes) | `C:/Users/klein/kz-ci/glitch-sweep/shots/plugin-catalog--900-light.png` | not fixed; FB-5 |
| GS-18 | app plugin page; plugin page; also opened "OOOlga Ownerowner@kalzit.testAccount"; opened "Open navigation"; opened "UsersOrganizationsSign-inRegistrationSes" | 360, 900; light, dark | edge-misaligned | `div.plugins > header.plugin-head`: button.button.button--secondary starts 11.5 px left of the text span.plugin-mark.plugin-mark--large | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/app-plugin-page--360-light.png` | not fixed; FB-5 |
| GS-19 | plugins | 360, 900, 1280, 1500, 2560; light | ring-partial | `label.plugins-search > input.plugins-search__input`: the focus ring leaves out part of the field div.plugins-filters > label.plugins-search: left (33 px), right (9 px), top (1.3 px), bottom (1.3 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/plugins--360-light.png` | not fixed; FB-5 |

## FB-6: Reports

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-20 | reports | 360, 900, 1280, 1500, 2560; light | ring-partial | `label.alert-search.report-search > input.input`: the focus ring leaves out svg.icon beside it: left (20 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/reports--360-light.png` | not fixed; FB-6 |

## FB-7: Shared: shell and kit components

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-21 | new panel; panel editor; trace panel editor; also opened "Help"; opened "Lagerbestand mxpxw7i7ldbhTempo Produktio"; opened "Lagerbestand mxpxw7i7ldbhUmsatzdaten der"; and 6 more | 360, 900, 1280, 1500, 2560; light, dark | double-frame | `h3.option-group__heading > button.option-group__toggle`: sits alone in the framed box div.lower-pane__panel > section.option-group.query-options, only a little larger, uneven (room left 0 px, right 0 px, top 0 px, bottom 16 px) | medium | Drop the box's frame (or the control's), or give the box even room; a lone control needs no second frame | `C:/Users/klein/kz-ci/glitch-sweep/shots/new-panel--360-light.png` | not fixed; FB-7 |
| GS-22 | invitation link; local sign in; mail confirmation link; page not found; and 9 more | 1280, 1500, 2560; light, dark | edge-misaligned | `div > div.access.access--split`: a.access__brand starts 6 px right of the text p.access__fine | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/invitation-link--1280-light.png` | not fixed; FB-7 |
| GS-23 | AI administration; account; add member; administration; and 115 more; also opened "Alert rules: OK (1)"; opened "New"; opened "OOOlga Ownerowner@kalzit.testAccount"; and 4 more | 360, 900, 1280, 1500, 2560; light, dark | edge-misaligned | `nav.shell__nav > section.shell__pins`: button.shell__pin-add starts 8 px left of the text h2.shell__group-heading | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/account--360-light--opened-open-navigation.png` | not fixed; FB-7 |
| GS-24 | AI administration; add member; administration; app plugin page; and 55 more; also opened "13 px14 px15 px16 pxLike the server"; opened "13 px15 px16 px14 px"; opened "Actions for Stand für die Filialen im No"; and 30 more | 900, 1280, 1500, 2560; light, dark | edge-misaligned | `ul.settings-nav__list > li.settings-nav__group`: a.settings-nav__link.active starts 4 px right of the text span.settings-nav__heading | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/add-member--900-light.png` | not fixed; FB-7 |
| GS-25 | new panel; panel editor; trace panel editor; also opened "Help"; opened "Lagerbestand mxpxw7i7ldbhUmsatzdaten der"; opened "New"; and 4 more | 900, 1280, 1500, 2560; light, dark | pane-too-tall | `div.editor-splits.editor-splits--collapsed > section.editor-splits__options`: 664 px high, the lowest 621 px empty (94 %) | low | Let the pane take its content's height (`align-self: start`, no stretch), or mark it `data-layout-fill` with the reason it fills | `C:/Users/klein/kz-ci/glitch-sweep/shots/new-panel--900-light.png` | not fixed; FB-7 |
| GS-26 | dashboards; data sources; saved analyses; users; also opened "Details of “Lagerbestand mxpxw7i7ldbh”" | 360, 900, 1280, 1500, 2560; light | ring-partial | `div.labelled-select > button.select.labelled-select__select`: the focus ring leaves out part of the field div.list-toolbar.dashboards-toolbar > div.labelled-select: left (39.9 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/dashboards--360-light.png` | not fixed; FB-7 |
| GS-27 | dashboard; dashboard add pane; dashboard editing; dashboard menu; and 14 more; also opened "Time range: Last 6 hours GMT+0"; opened "Time range: Last 6 hours"; opened "Time range: Last hour" | 360, 900, 1280, 1500, 2560; light | ring-partial | `div.time-picker__search > input.input`: the focus ring leaves out part of the field section.dash-add > div.time-picker__search: left (29 px) | high | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/dashboard-add-pane--900-light.png` | not fixed; FB-7 |
| GS-28 | ask; chat history; also opened "Dashboard as context" | 360, 900, 1280, 1500, 2560; light | ring-partial | `label.ask-history-page__search > input.ask-history-page__input`: the focus ring leaves out part of the field fieldset.ask-composer__picker > label.ask-history-page__search: left (33 px), right (9 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/ask--360-light--opened-dashboard-as-context.png` | not fixed; FB-7 |
| GS-29 | AI administration; account; administration; app plugin page; and 56 more; also opened "1 h6 h12 h72 h168 h24 h"; opened "Anfragen im Checkout mxpxw7i0qpaaAus Dat"; opened "CompactComfortableBalanced"; and 4 more | 360, 900, 1280, 1500, 2560; light | ring-partial | `label.settings-search__field > input.settings-search__input`: the focus ring leaves out part of the field div.settings-search > label.settings-search__field: left (33 px), right (9 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/account--360-light.png` | not fixed; FB-7 |
| GS-30 | explore; explore result; trace search; trace span events; and 1 more; opened "Time range: Last hour" | 360; light, dark | scroll-in-scroll | `body > div.time-picker`: scrolls down (84 px) inside the page, which scrolls the same way (805 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/explore-result--360-light--opened-time-range-last-hour.png` | not fixed; FB-7 |
| GS-31 | explore; explore result; trace search; opened "Add step" | 360; light, dark | scroll-in-scroll | `div.dialog.dialog--large > div.dialog__body`: scrolls down (181 px) inside the page, which scrolls the same way (805 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/explore-result--360-light--opened-add-step.png` | not fixed; FB-7 |
| GS-32 | AI administration; app plugin page; audit log; backup target form; and 35 more; opened "Any action"; opened "Last 5 minutesLast 15 minutesLast 30 min"; opened "OrganizationsSign-inRegistrationSessions"; and 8 more | 360, 1280; light, dark | scroll-in-scroll | `div.select-popup > div.select-popup__list`: scrolls down (438 px) inside the page, which scrolls the same way (3270 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/ai-administration--360-light--opened-usersorganizationssign-inregistrationses.png` | not fixed; FB-7 |
| GS-33 | AI administration; data source; explore; explore result; and 13 more; also opened "Anfragen im Checkout mxpxw7i0qpaaAus Dat"; opened "Connection 5432"; opened "Europe/Berlin"; and 8 more | 900, 1280, 1500, 2560; light, dark | scroll-in-scroll | `div.shell > main.shell__main`: scrolls down (3018 px) inside the page, which scrolls the same way (1599 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/ai-administration--900-light.png` | not fixed; FB-7 |
| GS-34 | explore; explore result; trace search; opened "Add step" | 360; light, dark | scroll-in-scroll | `div.step-catalog__columns > div.step-catalog__left`: scrolls down (628 px) inside div.dialog.dialog--large > div.dialog__body, which scrolls the same way (181 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/explore-result--360-light--opened-add-step.png` | not fixed; FB-7 |
| GS-35 | AI administration; app plugin page; backup target form; backups in use; and 25 more; also opened "13 px15 px16 px14 px"; opened "Any action"; opened "CompactComfortableBalanced"; and 10 more | 900, 1280, 1500, 2560; light, dark | scroll-in-scroll | `nav.settings-nav > ul.settings-nav__list`: scrolls down (486 px) inside div.shell > main.shell__main, which scrolls the same way (3018 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/ai-administration--900-light.png` | not fixed; FB-7 |
| GS-36 | dashboard time picker; explore; explore result; new panel; and 6 more; also opened "Time range: Last 6 hours GMT+0"; opened "Time range: Last 6 hours"; opened "Time range: Last hour" | 360; light, dark | scroll-in-scroll | `section.time-picker__quick > ul.time-picker__presets`: scrolls down (544 px) inside body > div.time-picker, which scrolls the same way (236 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/dashboard-time-picker--360-light.png` | not fixed; FB-7 |

## FB-8: Shell and Start

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-37 | home; opened "OOOlga Ownerowner@kalzit.testAccount" | 1280; light, dark | controls-wrap | `div.menu > button.menu__item`: a short label on 2 lines | low | Keep short labels on one line and give the group room (or stack it as a list on narrow panes) | `C:/Users/klein/kz-ci/glitch-sweep/shots/home--1280-light--opened-ooolga-ownerowner-kalzit-testaccount.png` | not fixed; FB-8 |
| GS-38 | command palette | 360; light, dark | scroll-in-scroll | `div.palette > div.palette__list`: scrolls down (938 px) inside the page, which scrolls the same way (834 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/command-palette--360-light.png` | not fixed; FB-8 |

## FB-9: Traces

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-39 | trace span events; trace waterfall; opened "Help"; opened "Lagerbestand mxpxw7i7ldbhUmsatzdaten der"; opened "New"; and 2 more | 1280; light, dark | controls-wrap | `aside.span-detail > div.tabs`: 4 buttons on 2 lines | low | Keep short labels on one line and give the group room (or stack it as a list on narrow panes) | `C:/Users/klein/kz-ci/glitch-sweep/shots/trace-span-events--1280-light--opened-new.png` | not fixed; FB-9 |
| GS-40 | trace search; also opened "Add step"; opened "Lagerbestand mxpxw7i7ldbhUmsatzdaten der"; opened "OOOlga Ownerowner@kalzit.testAccount"; and 3 more | 360; light, dark | edge-misaligned | `div.query-editor.trace-query > div.trace-query__ql`: button.button.button--ghost starts 9 px right of the text span.trace-query__ql-label | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/trace-search--360-light.png` | not fixed; FB-9 |
| GS-41 | trace search; also opened "Add step"; opened "Lagerbestand mxpxw7i7ldbhUmsatzdaten der"; opened "OOOlga Ownerowner@kalzit.testAccount"; and 3 more | 360; light, dark | edge-misaligned | `div.query-editor.trace-query > fieldset.trace-query__tags`: button.button.button--ghost starts 9 px right of the text legend.field__label | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/trace-search--360-light.png` | not fixed; FB-9 |
| GS-42 | trace dashboard; also opened "More ways to share"; opened "OOOlga Ownerowner@kalzit.testAccount"; opened "Open navigation"; and 3 more | 360; light, dark | edge-misaligned | `div.trace > div.trace__bar`: button.button.button--ghost starts 9 px right of the text h3.trace__title | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/trace-dashboard--360-light.png` | not fixed; FB-9 |
| GS-43 | trace panel editor; also opened "Lagerbestand mxpxw7i7ldbhUmsatzdaten der"; opened "OOOlga Ownerowner@kalzit.testAccount"; opened "Time range: Last 6 hours" | 360; light, dark | scroll-in-scroll | `div.trace > div.trace`: scrolls down (118 px) inside the page, which scrolls the same way (1618 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/trace-panel-editor--360-light.png` | not fixed; FB-9 |
| GS-44 | trace span events; trace waterfall; also opened "Add step"; opened "Help"; opened "Lagerbestand mxpxw7i7ldbhUmsatzdaten der"; and 4 more | 360, 1280; light, dark | scroll-in-scroll | `div.trace-body > aside.span-detail`: scrolls down (85 px) inside the page, which scrolls the same way (624 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/trace-span-events--360-light.png` | not fixed; FB-9 |
| GS-45 | trace panel editor; also opened "Lagerbestand mxpxw7i7ldbhUmsatzdaten der"; opened "Open navigation"; opened "Show child spans" | 360; light, dark | scroll-in-scroll | `div.trace-main > div.trace-grid`: scrolls down (270 px) inside div.trace > div.trace, which scrolls the same way (118 px) | medium | Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason | `C:/Users/klein/kz-ci/glitch-sweep/shots/trace-panel-editor--360-light.png` | not fixed; FB-9 |

## FB-10: Verwaltung (organization)

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-46 | roles; teams; opened "More for Berichte lesen mxpxw7eqa7o7"; opened "More for Vertrieb Nord und Süd mxpxw7ech" | 360; light | ring-partial | `div.menu.toolbar-menu__list > button.menu__item.toolbar-menu__item--danger`: the focus ring leaves out part of the field main.shell__main > div.menu.toolbar-menu__list: left (5 px), right (5 px), top (5 px), bottom (5 px) | medium | Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input | `C:/Users/klein/kz-ci/glitch-sweep/shots/roles--360-light--opened-more-for-berichte-lesen-mxpxw7eqa7o7.png` | not fixed; FB-10 |

## FB-11: Verwaltung (server)

| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |
|---|---|---|---|---|---|---|---|---|
| GS-47 | sign-in settings | 900; light, dark | controls-wrap | `div.sso > div.tabs`: 3 buttons on 2 lines | low | Keep short labels on one line and give the group room (or stack it as a list on narrow panes) | `C:/Users/klein/kz-ci/glitch-sweep/shots/sign-in-settings--900-light.png` | not fixed; FB-11 |
| GS-48 | backups in use | 900; light, dark | controls-wrap | `header.settings-section__header > div.settings-section__actions`: 3 buttons on 2 lines | low | Keep short labels on one line and give the group room (or stack it as a list on narrow panes) | `C:/Users/klein/kz-ci/glitch-sweep/shots/backups-in-use--900-light.png` | not fixed; FB-11 |
| GS-49 | settings: /admin/server/about; also opened "New"; opened "OOOlga Ownerowner@kalzit.testAccount"; opened "Open navigation"; and 1 more | 360, 900, 1280, 1500, 2560; light, dark | edge-misaligned | `div.about-notes > section.about-notes__earlier`: summary starts 13.6 px right of the text h3.about-notes__title | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/settings-admin-server-about--360-light.png` | not fixed; FB-11 |
| GS-50 | AI administration; also opened "New"; opened "OOOlga Ownerowner@kalzit.testAccount"; opened "Open navigation"; and 1 more | 360, 900, 1280, 1500, 2560; light, dark | edge-misaligned | `div.ai-admin > section.card`: a.button.button--ghost starts 16 px left of the text p.ai-card__body.settings-hint | low | Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same | `C:/Users/klein/kz-ci/glitch-sweep/shots/ai-administration--360-light.png` | not fixed; FB-11 |
| GS-51 | settings search; also opened "New" | 900, 1280, 1500, 2560; light, dark | outside-frame | `div.settings-search__popup > div.settings-search__results`: cut by div.shell > main.shell__main on the bottom (60 px) | high | Keep it inside: size it to its frame (max-width/max-height), or place the popup so it flips into the viewport and out of the clipping box | `C:/Users/klein/kz-ci/glitch-sweep/shots/settings-search--900-light.png` | not fixed; FB-11 |
