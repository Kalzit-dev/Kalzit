# Phone patterns: decisions to take

A small set of phone patterns that fix the findings in [findings.md](findings.md) once, in the kit
(`ui/src/components/`), instead of screen by screen. They build on what the owner already
decided and do not reopen it:

- `MobileNav.dc.html` (25 Nov): below 48rem a slim top bar and the sidebar as a left drawer; on a
  dashboard the variables as one "Filter" button with the count that opens a sheet from below;
  secondary actions go into "..." before a label is shortened; nothing scrolls sideways.
- `Redesign089.dc.html` frames 9, 14 and 18, `Start089.dc.html` frame 13: one column, 44 px tap
  targets, dialogs fill the screen on a phone, Save as a bar at the bottom, settings and catalogs as
  sheets from below.

Each decision lists its options with the recommended one first, the findings it fixes and the kit
components that carry it. "Phone" means below the phone breakpoint of D9.

## D1. Tabs and segment rows that do not fit

Fixes M-1, M-2, M-3, part of M-9.

- **A (Recommended): the row becomes a select when it does not fit.** Tabs measure themselves;
  when their labels need more room than the row has, they show one select with the current tab
  ("Bereich: Regeln") that lists all tabs with their counts. Reason: every area stays visible
  by name and nothing ends mid-word, as MobileNav asks ("nothing scrolls sideways").
- B: keep the sideways scroll, add a fade at the cut edge and scroll the current tab into view.
  Cheaper, but the areas after the cut stay hidden until someone tries to swipe.
- C: wrap the tabs onto two lines. Everything shows, but two rows of tabs read as two groups and
  cost height.

Kit: `Tabs.tsx` and `tabs.css` (remove the phone `overflow-x: auto`), `SegmentedControl.tsx`
(same rule, it already turns into a select in the settings frame), `Select.tsx`.

## D2. Wide tables

Fixes M-4, M-5, M-6.

- **A (Recommended): stacked rows by default on phones, data grids keep their columns.** The
  kit's Table stacks every list table on phones: the first column as the row's title, the others as
  label and value below it, the row's actions in its "..." (as dashboards, data sources, alerting
  and reports already do with `stackTable.ts`). Only result tables (Explore, table panels) are
  marked as a data grid and keep scrolling sideways, with the first column pinned. Reason: one
  phone style for every list, and the screens that already stack set the look.
- B: every table scrolls sideways with a pinned first column. Little work, but a list of plugins
  or instances is then read through a 120 px window.
- C: hide low-priority columns on phones. Keeps a table look, but information silently goes
  missing and every table needs a priority per column.

Kit: `Table.tsx`, `table.css`, `stackTable.ts` (move the stacking from the screens into the
component), `List.tsx` for lists that are not tables.

## D3. Dialogs on phones

Fixes M-2 (with D1), M-15, M-16.

- **A (Recommended): full-screen sheet.** Below the breakpoint a dialog fills the screen: the title
  line with the X stays at the top, the body is the one scroller, the footer with the action stays
  at the bottom above the safe area. Redesign089 frame 14 already says this for the silence dialog.
  Reason: the whole width for the content, the action always in reach of a thumb, and only one
  scroll.
- B: sheet from below up to 90 % of the height. Keeps a hint of the page behind, but a long
  dialog (share, add step) needs the full height anyway.
- C: keep the floating box. No work, but the footer stays at the end of the scroll and 32 px of
  width are lost to the margins.

Kit: `Dialog.tsx`, `dialog.css`; `Drawer.tsx` and `drawer.css` follow the same rule (the data
source details drawer of M-5 is a full-screen sheet on phones too).

## D4. Pickers, long menus and result popups

Fixes M-12 (variables), M-17, M-18.

- **A (Recommended): sheets from below for pickers and lists, anchored menus for short action
  menus.** The time picker, the dashboard variables (MobileNav decision 6), selects with more
  than seven options and the settings search results open as a sheet from below on phones, with
  their own scroll and 44 px rows; short action menus ("...", panel menu) stay anchored menus
  with 44 px rows. Reason: lists and forms need room and a reachable end; short menus are faster in
  place.
- B: every menu and select as a sheet from below. One rule, but a three-item "..." menu becomes a
  slow trip to the bottom of the screen.
- C: keep anchored popovers, capped to the viewport with their own scroll. Small change, but the
  time picker's form and long lists stay cramped and in reach of no thumb.

Kit: `Popover.tsx`, `Select.tsx`, `Menu.tsx`, `ToolbarMenu.tsx`, `menuPlacement.ts`; a sheet
variant of `Drawer.tsx` (from the bottom edge) shared by all of them.

## D5. Side panels, filter blocks and summary cards

Fixes M-7, M-8, M-9, M-10, M-11, part of M-23.

- **A (Recommended): content first, the rest behind one row.** On phones a list page shows its
  header, one row with a select for the side panel's place (folder, settings section) and a
  "Filter" button with the count of active filters (opening a sheet), then the list. Summary
  cards shrink to one line of counts that filter the list. Side panels of editors and Ask open as
  a sheet from a header button. Reason: the first screen shows what the page is for, and it is
  the same "Filter" pattern the owner chose for dashboard variables.
- B: stack the side panel below the content. The content comes first, but the folders and
  filters are hard to find at the end of a long list.
- C: keep it above, collapsed into a disclosure. Small change, but toolbars and cards stay above
  the list.

Kit: `ListToolbar.tsx` (filter button and sheet), `Page.tsx` (where side panels go on phones),
`Card.tsx` / `FigureTile.tsx` (compact count line), `Drawer.tsx` sheet variant from D4.

## D6. Touch sizes and form fields

Fixes M-19, M-20, M-21, part of M-14 and M-22.

- **A (Recommended): 44 px controls and 16 px field text under `pointer: coarse`.** One control
  height token (`--size-control`) is 44 px when the main pointer is coarse and 32 px otherwise;
  icon buttons keep their icon size and get a 44 px hit area; checkboxes and switches count with
  their label. Form fields use 16 px text under a coarse pointer, so iOS does not zoom on focus
  (no `maximum-scale`, people may still zoom). Inline links in running text keep their size.
  Reason: it follows the device, so a touch laptop gets it and a narrow desktop window does not.
- B: the same, but only below the phone width. Simpler to test, but a touch tablet in landscape
  keeps 32 px targets and iOS zoom.
- C: 40 px as a compromise everywhere on touch. Denser, but under the 44 px the boards use.

Kit: `Button.tsx`, `IconButton.tsx`, `Field.tsx`, `TextField.tsx`, `Select.tsx`,
`Checkbox.tsx`, `Switch.tsx`, `Tabs.tsx`, `SegmentedControl.tsx`, `Menu.tsx` rows,
`Breadcrumbs.tsx`; the tokens in the theme file. The query editor (CodeMirror) gets the 16 px
under a coarse pointer too.

## D7. Dashboard toolbar and edit mode on phones

Fixes M-12, M-13.

- **A (Recommended): one row and a bottom bar, as MobileNav frame 4.** View: time range (takes the
  room), "Filter (n)" (D4 sheet), refresh, "..." with share, edit, star, zoom and the rest. Edit:
  the same row, Save and Discard in a bar at the bottom (the SaveBar variant Redesign089 uses for
  alert rules); the "Bearbeiten" badge leaves the top bar so the title keeps its room. Reason: it is
  the approved board, and it gives the first panel about 100 px more.
- B: two rows (time and filter; actions). Less change, still about 100 px of toolbar.
- C: one row that scrolls sideways. Short, but the actions after the cut are hidden (as M-1).

Kit: `ToolbarMenu.tsx`, `SaveBar.tsx` (bottom variant), `Select`/sheet from D4.

## D8. Graph canvas on touch

Fixes M-25, M-26.

- **A (Recommended): a resting canvas that one finger scrolls past.** On touch the canvas starts
  at rest: one finger scrolls the page, pinch zooms the page. A tap on the canvas (or an
  "Bedienen" button) makes it active: drag pans, pinch zooms, tap selects, long press opens the
  node menu, a lasso button replaces the right-drag; "Fertig" or a tap outside ends it. The tools
  collapse into one row with "..."; a narrow canvas fits the graph to the view. Reason: the page
  stays scrollable and every desktop gesture keeps a touch equivalent.
- B: two fingers pan and zoom the graph, one finger scrolls the page, with a "Zwei Finger
  verwenden" hint (as maps do). Familiar, but tapping a node and lasso still need their own
  answers, and the hint shows on every swipe.
- C: in the grid the graph is a still preview; a tap opens the panel full screen with all
  gestures. Clear, but a dashboard of graphs is read one panel at a time.

Kit: none for the gestures (`ui/src/panels/graph/`); `IconButton.tsx`, `ToolbarMenu.tsx` for the
tool row. A board frame is needed before building.

## D9. One phone breakpoint

Fixes M-27, M-28.

- **A (Recommended): one breakpoint, one spelling, 768 px is a tablet.** Phone is `(width < 48rem)`
  everywhere; CSS uses only that spelling (and `(width >= 48rem)`), JS reads one constant from one
  module instead of `WIDE_QUERY`, `PHONE_QUERY` and `SINGLE_COLUMN`; a kit test refuses any other
  spelling of 48rem. At 768 px an iPad in portrait gets the rail and the two-column grid. Reason:
  the overlap at exactly 768 px disappears, and a tablet is not treated as a phone.
- B: one spelling, but `(width <= 48rem)`, so 768 px stays a phone. Fixes the overlap and changes
  nothing visible on tablets, which keep the drawer and the one-column dashboard.
- C: a third band for tablets (48rem to 64rem) with its own rules. Best fit for tablets, but a
  third layout to draw, test and keep.

Kit: a `breakpoints.ts` beside the tokens, used by `sidebarState.ts`, `PanelCard.tsx` and
`HeldGraphPanel.tsx`; the check in `kit.test.ts`.

## D10. Keyboard hints on touch screens

Fixes M-24, part of M-16.

- **A (Recommended): hide keyboard hints when there is no keyboard pointer.** Kbd keys and
  sentences that only explain shortcuts are hidden under `(pointer: coarse) and (hover: none)`;
  where a sentence explains more than the shortcut, its shortcut part is a separate piece the
  same rule hides. Reason: on a phone they describe keys that do not exist.
- B: replace them with touch words ("Tippe auf Ausführen"). Clearer, but every hint needs a second
  text in both catalogs.
- C: keep them. No work; phones keep showing "Strg+Eingabe".

Kit: `Kbd.tsx`, `Hint.tsx`, a `keyboard-only` utility next to them; the editor help texts in the
i18n catalogs split where needed.

Trade-off, as built (#722): the media query cannot tell a keyboard. A tablet with a Bluetooth
keyboard and no mouse or trackpad also matches `(pointer: coarse) and (hover: none)` and loses the
inline hints, though its keys work. The shortcuts stay findable there: the full list opens from
the top bar's help menu ("Tastenkürzel") and from the command palette, without a key, and neither
the list nor the palette's entries are hidden. A tablet with a trackpad or mouse reports a fine
pointer and keeps the hints. Where a sentence only gave a key and said nothing else (Explore's
empty state), touch screens get the same sentence without the key (`touch-only`).

## Order of work, once decided

1. D9 (one breakpoint) and D6 (sizes): the base every other pattern measures against.
2. D1, D2, D3, D4 in the kit, each with its glitch and layout rule from the gate proposal.
3. D5 and D7 on the screens (dashboards list, data sources, alerting, settings frame, dashboard).
4. D8 after a board frame for the graph on touch; D10 alongside.
