# Widgets: design check of every panel type (0.9.2)

Date: 2026-12-31. Base: `ux/kit-all-2` at `465a70c19` (the UI kit branch). Owner's question: do
all widgets fit the design, and would a stranger believe that they come from one product?

Short answer: at a comfortable size with ordinary data, yes. The card, the fonts, the axis text,
the tooltips, the focus ring and the error state are one family. The family breaks in four places:
small tiles, many or long names, the states without data, and the panels that bring their own
tools (graph, map, trace). Nothing here is a product fix; this file lists what was seen and where
the fix belongs.

## How it was checked

- The picture spec `ui/e2e/widgets/widgets.shots.ts` (config `ui/e2e/widgets.config.ts`, fixed
  answers in `ui/e2e/widgets/data.ts`) opens one dashboard per panel type and seven dashboards
  with all types side by side. It is no part of the gate or of any test run; start it with
  `npx playwright test -c e2e/widgets.config.ts` in `ui/` (on a runner, six shards take about
  four minutes each).
- Per type: a large (12 x 10 grid cells), a middle (8 x 6), a small (4 x 4), a 3 x 3 and the
  smallest tile the grid allows (2 x 2); ordinary data, many series with long names, and a unit
  with thresholds where the type reads field options; loading, an empty answer, a failed query, a
  failed request and no query. The first large tile also with the pointer on it, with keyboard
  focus on its menu and with the menu open (1280 px only).
- German, light and dark, at 1280, 2560 and 390 px (the phone at twice the scale). 318 pictures,
  taken on GitHub (run 53020397533 of the throwaway branch `check/widget-check`, with the program
  built in run 53005971569 from the same tree).
- The contact sheets and the pictures named below are in the repository `kalzit-visual`, folder
  `findings/widgets-092/` (pull request 131 there):
  https://github.com/Kalzit-dev/kalzit-visual/tree/8440cdd03849d52656d1f4895e91ed9fc22fdfad/findings/widgets-092
  The picture spec (`ui/e2e/widgets.config.ts`) makes all 318 again.
- Already known and not repeated here: `docs/quality/ui/bughunt-092.md` (PANELS-20 to PANELS-27,
  DASH-*) and the picture findings of pull request 1002 (F9, F13, PH-1, PH-7, KDW-*). Where a
  finding here has the same cause, it says so.

## Every type

23 panel types in `ui/src/panels/registry.ts`, plus the card around them.

| Type | Verdict | Why |
|---|---|---|
| timeseries | small corrections | Legend, the 3 x 3 tile, series colours (W-24, W-10, W-12) |
| stat | small corrections | Names vanish first, "–" as empty state, phone (W-04, W-23, W-31) |
| gauge | small corrections | One value is fine; ten values stand in one row of dots (W-02) |
| bargauge | small corrections | Long names leave no room for the bars (W-03) |
| bar | small corrections | Turned and identical category names, small tiles, empty state (W-18, W-10, W-23) |
| table | fits | Only the shared empty state (W-23) and the smallest tile (W-22) |
| piechart | small corrections | Legend text, colours repeat from the ninth slice (W-16, W-11) |
| histogram | small corrections | Small tiles, edges of the buckets, many fields (W-10, W-28, W-32) |
| xy | small corrections | A legend of three lines takes the whole plot (W-01); frame and grid (W-26) |
| trend | fits | Only the shared rules for small tiles (W-10) |
| heatmap | small corrections | Row names cut at their start (W-15) |
| state-timeline | small corrections | Rows as tall as the tile, loud fills (W-14) |
| status-history | small corrections | Legend lists every value instead of the steps (W-13) |
| documents | small corrections | The hint line takes the small tile; empty state (W-21) |
| schema | small corrections | Path column five letters wide; search field before the data (W-19) |
| distribution | small corrections | Words broken in the middle, wrong sentence when empty (W-20) |
| document | fits | Only the smallest tiles |
| network | needs a redesign | Three lines of tools and two of legend before the graph (W-07) |
| hierarchy | needs a redesign | Same tools; a wide tree is not fitted (W-07, W-08) |
| path | small corrections | Chips grow into blobs; cut at the edge in dark (W-17) |
| map | needs a redesign | Status line, switch, a box in the box, tools over the map (W-06) |
| trace | needs a redesign | Title, search, filter and two links before the waterfall (W-09) |
| text | fits | Words break anywhere in a narrow tile (W-29) |
| the card | small corrections | Error state overlaps the title; six forms of "nothing to show" (W-05, W-23, W-25) |

Fits: 4. Small corrections: 15. Needs a redesign: 4 (the four with their own tools). "Redesign"
means the dashboard form of the panel, not its drawing: graph, map and waterfall themselves look
right.

What already holds the family together, and should stay as it is: the card (one line, radius and
surface; title 13 px medium on one line with an ellipsis), axis and legend text in one size and
tone, one tooltip card for every chart, a neutral focus ring, the menu with its three groups, no
accent borders, no bars on the left, the failed state in one form for all 22 types with a query,
and red used for errors and for the highest threshold.

## Findings

Severity: high (a stranger sees it at once or the panel cannot be read), medium, low. Size of the
fix: S (a few lines in one file), M (one component or several files), L (needs a board). "Owner
first" marks findings whose fix changes the look enough that the owner should see a picture
before it is built. File and line as on `465a70c19`, under `ui/src/` unless the path says
otherwise.

| Id | Type | Picture | What is wrong | How it should be | Where | Severity | Size | Owner first |
|---|---|---|---|---|---|---|---|---|
| W-01 | xy | `W-01-xy-legend-collapses.png` | With a legend of three lines the plot of a middle tile (8 x 6) has no height left: all points lie on one line under the title, the axes read "20" and "50". The same in the small tile and on the phone. The time series with the same legend keeps its plot. | The plot keeps a least height; the legend gives way first (one line, then none), as in the time series. | `panels/xy/XYChart.tsx:450` (`WithLegend`), `panels/xy/xy.css:6-18`, `panels/viz.css:271` (`--legend-room`) | high | S | no |
| W-02 | gauge | `W-02-gauge-many-values.png` | Ten values stand in one row: dials of 30 px in a tile of 480 x 390 px, their names ("Rec…") at the lower edge, 150 px away from the dial they belong to. In the small tile only dots and the letter R are left. | Wrap into rows so that each dial gets the largest square that fits (two rows of five here); the name directly under its dial, cut in the middle; below a least dial size the tile shows values as a list. | `panels/viz.css:433-449` (`.gauge__list`: one row, `grid-auto-flow: column`), `panels/gauge/index.tsx` | medium | M | no |
| W-03 | bargauge | `W-03-bargauge-names-eat-bars.png` | The name column is as wide as the longest name: with long names no bar is drawn at all, the panel is a list of names and numbers. In the 3 x 3 tile the number itself is cut ("1…"). In the small tile the last row is cut through its middle. | Names take at most 40 % of the width and are cut with an ellipsis (whole in the title); a number is never cut, the name gives way instead; rows are whole or not shown. | `panels/viz.css:531-543` (`grid-template-columns: minmax(…, max-content) …`), `:708` (`.bargauge--narrow`) | medium | S | no |
| W-04 | stat | `W-04-stat-names-dropped.png` | With several values the names are the first thing to go: a middle tile shows ten bare numbers ("22,8 32,4 43,1 …") although each cell has 48 px of free height. In the 3 x 3 tile the numbers are cut at their top. | The trend line goes first, then the padding, then the number steps down one size; a value without its name is the last step and only for a single value. Cells that do not fit scroll or are counted ("+4"). | `panels/stat/index.tsx:112` (`NAME_FROM_REM`), `:132-153`, `:208` | medium | S | no |
| W-05 | the card | `W-05-states-error-overlaps-title.png` | The failed state is taller than a 5 x 5 tile: it is centred, so its sign slides up over the panel's title ("schlägt…" with a circle on the g) and "Untersuchen" is cut at the lower edge. The sign is there twice, amber in the header and grey in the body. | The state starts under the header and scrolls or, better, steps down with the height: sign and heading only, the sentence in the tooltip, the two actions in the menu. One sign: the header's. | `features/dashboards/dashboards.css:1281-1295` (`.panel-state`: `height: 100%`, `justify-content: center`, no overflow), `features/dashboards/PanelProblem.tsx:276-281` | high | S | no |
| W-06 | map | `W-06-map-chrome.png` | Before the map: a status sentence ("10 von 10 Zeilen auf der Karte ohne Kartenbilder"), the switch Karte/Tabelle, then the map in a bordered, rounded box of its own inside the card, with zoom buttons and the source note over it, then a legend line. In a middle tile the map is a strip of 95 px with a third covered by buttons, and city names lie over the points; in the small tile there is no map. | On a dashboard the map goes to the card's edges, as the board allows for tables and graphs (Panels, frame 2). Status and switch move into the menu or show on hover and focus; scale and source note follow the board XYMapTrend ("rücken ins Menü") below a least size; the zoom buttons show on hover. | `panels/map/MapPanel.tsx:179-184` (`map-panel__head`), `panels/map/map.css:41-42` (border and radius of the inner box) | high | L | yes |
| W-07 | network, hierarchy | `W-07-network-tools-fill-the-tile.png` | Every graph panel carries the tools of the analysis page: layout choice, Graph/Tabelle, Stil, Filter, Explorer, pointer mode, undo, more, download, a count sentence, a legend and "Größe nach Anzahl der Kanten". In a middle tile the graph gets 40 px; in a small tile nothing is drawn. Network offers the layout as a quiet menu ("Kräfte"), hierarchy as a bordered select: two controls for the same choice. | A dashboard shows the graph and one legend line; the tools belong to "Ansehen" (the View panel) and appear in the tile only on hover or focus, in one row over the drawing, not above it. Below a least height the legend goes too. One control for the layout in both types. | `panels/graph/GraphToolbar.tsx`, `panels/graph/GraphPanelBody.tsx`, `panels/graph/Legend.tsx`, `panels/graph/graph.css` | high | L | yes |
| W-08 | hierarchy | `W-08-hierarchy-wide-tree.png` | A tree with 24 leaves is drawn as one line across the middle of the tile, the names on top of each other, with the upper and lower half of the tile empty. The fit looks at the width only. | A wide level wraps or the tree turns (left to right) when it is more than about four times wider than tall; names of a crowded level show on hover. | `panels/graph/layoutEngine.ts` (layered layout), `panels/graph/labelCollisions.ts` | medium | M | yes |
| W-09 | trace | `W-09-trace-chrome-and-boxes.png` | One trace: title line, "In Explore öffnen", search field, three-way filter, "Alle aufklappen / Alle zuklappen", the overview, then the waterfall. A middle tile ends before the first span. A list of traces: the chart and the table each stand in a bordered box inside the card; the duration is printed over the end of a long service name ("…produktion2,4 s"). Same cause as F13 and PH-7 of pull request 1002, here for every size. | In the tile: title line and waterfall. Search, filter and the two links show from a least height on (or on hover), in one row. No boxes in the card: chart and table are divided by one line. The name column is cut before the duration. | `panels/trace/TracePanel.tsx:133-175`, `panels/trace/TraceList.tsx`, `panels/trace/trace.css:274-322` | high | L | yes |
| W-10 | bar, xy, trend, histogram, heatmap, timeseries | `contact-smallest-light.png`, `contact-small-light.png`, `W-10-bar-small-sizes.png` | Small tiles keep axes that no longer fit: tick names over each other ("0 250500750", "2.505.000"), category names over the bars, the heatmap reduced to its colour scale. The time series does it right at 2 x 2 (a bare line) but at 3 x 3 it draws one vertical stroke. | One rule for all drawings, by the room they get: full; without legend; without axis names (two ticks at most); the bare mark. The same thresholds in every type. See R1. | `panels/timeseries/ChartShell.tsx`, `panels/valueAxis.tsx`, `panels/categoryAxis.ts`, `panels/bar/index.tsx`, `panels/xy/XYChart.tsx`, `panels/histogram/index.tsx`, `panels/heatmap/index.tsx`, `panels/trend/index.tsx` | high | M | no |
| W-11 | every type with series colours | `W-11-dark-fourth-series-is-red.png`, `contact-crowded-dark.png` | In the dark theme the fourth series colour is a full red (`oklch(60% 0.192 28)`), the red of "failed": the fourth bar of a bar gauge and the fourth slice of a pie read as an error. In light it is a quiet salmon. From the ninth series on the colours start again, so a pie with twelve slices has three blue and two brown ones, two of the blues side by side. | Dark: the fourth colour as far from the danger red as in light (lower chroma, hue toward orange). More than eight parts: the rest in a ninth, neutral step, or gathered as "Weitere" as the XY chart does. | `styles/tokens.css:77` (`--chart-4`), `:74-81`, `panels/fieldConfig/seriesColor.ts` | medium | S | yes |
| W-12 | timeseries, trend, bar, pie | `W-12-first-and-third-series-both-blue.png` | Series one and three are both blue (hue 241 and 249, lightness 58 % and 48 %): as lines of 1 px and as legend marks they cannot be told apart ("Umsatz Region Nord" and "Umsatz Region Süd"). | The third colour clearly lighter or of another hue (the sky blue of the order the palette follows), checked on a 1 px line, not on an area. | `styles/tokens.css:74-76`; `panels/timeseries/styles.test.ts` pins the values | medium | S | yes |
| W-13 | status-history | `W-13-status-history-legend.png` | With thresholds the legend lists every value that occurs as an entry of its own, in the order found: "70 % 80 % 90 % 60 % 50 % 40 % 100 %", seven entries in three colours. | The legend names the steps: "unter 70 %", "70 bis 90 %", "ab 90 %", in rising order, as the map does ("trägt die Stufen als Wort"). | `panels/state/index.tsx:72` (`StateLegend`), `panels/state/stateData.ts:93` | medium | S | no |
| W-14 | state-timeline, status-history | `W-14-state-fills-dark.png` | The rows share the whole height: three rows in a large tile are bars 100 px tall in full green, amber and red, the loudest surface on any dashboard, in dark even more. | A largest row height (about 32 px), rows from the top; fills one step calmer than the status text colours. | `panels/viz.css:846-849` (`.state__row { flex: 1 1 0 }`) | medium | S | yes |
| W-15 | heatmap | `W-15-heatmap-labels-cut-left.png` | Row names are cut at their start and their end: "ergabepunkt B…", "sweichstandor…"; with a unit "!80 ms – 305 ms". The first letters lie outside the drawing. Same cause as PANELS-21 (digits), here for names and units. | Names start at the left edge and are cut at the end only; the label column grows up to a third of the width. | `panels/heatmap/index.tsx` (label width of the rows) | medium | S | no |
| W-16 | piechart | `W-16-pie-legend-words.png` | Each legend entry repeats the column names in the line: "Nord Wert 48.200 Prozent 24,7 %", five times. | Name, value and share as three aligned columns without the words (they are the heading of a legend table), or "Nord 48.200 · 24,7 %". | `panels/fieldConfig/Legend.tsx:186-187`, `panels/piechart/index.tsx:483` | low | S | yes |
| W-17 | path | `W-17-path-chips-dark.png` | Nodes are pills (`--radius-pill`), the only pills in any panel; a long name wraps and the pill becomes a round blob of three lines. In dark the chips are darker than the card and are cut at the card's edge without an ellipsis. | The kit's chip form (small radius), one line with an ellipsis, the same tone in both themes. | `panels/graph/graph.css:1212-1222` (`.path__node`) | low | S | no |
| W-18 | bar | `W-18-bar-labels.png` | Category names are turned by 45° although they fit flat ("Januar" to "Juni" in a tile 320 px wide; "Nord Ost Süd West Ausland"). Long names are cut at the end, so seven categories read "Rechenzen…". With four value-axis ticks in 60 px the tick names touch. | Flat while the names fit their group; turned names cut in the middle when they share their start; ticks by the height (not more than one per 24 px). | `panels/categoryAxis.ts:44-60`, `panels/bar/index.tsx:838`, `panels/valueAxis.tsx` | medium | M | no |
| W-19 | schema | `W-19-schema-columns-and-controls.png` | The path column shows five letters ("order…", "custo…") beside 200 px of free room in the row. The search field, the check box and the count line stand before the table: a small tile shows only them. The counts are set without spaces ("Pfade: 17·Dokumente: 12·Mit Ausreißern: 3"). | The path column takes the free room; search and check box show from a least height on; counts with spaces around the dots. | `documents/documents.css:176-190` (`.schema__path`), `panels/schema/index.tsx` | medium | S | no |
| W-20 | distribution | `W-20-distribution.png` | Long values break inside words ("Ausweichstando rt"); the bars are cut at the lower edge of a large tile; an empty answer says "Keine Zahlenfelder im Ergebnis." (there are no documents at all, as in PANELS-26 for the pie). | Values on one line with an ellipsis; the bars inside the tile; the shared empty sentence. | `panels/distribution/index.tsx:137-140` | medium | S | no |
| W-21 | documents | `W-21-documents-hint.png` | "Wähle einen Wert, um seinen Pfad zu kopieren oder danach zu filtern." stands in every tile; in a small one it is all there is. With an empty answer the tile says "0 Dokumente." and keeps the hint. | No hint on dashboards (it belongs to Explore and the editor, or behind the info button); the shared empty state. | `panels/documents/index.tsx:233-237`, `:103` | medium | S | no |
| W-22 | table | `W-22-table-small-and-empty.png` | The smallest tile cuts the heading row in half. An empty answer shows the heading row and nothing else. Booleans read "true" and "false" in a German page. | Heading row whole or left out; under the headings the shared empty sentence; "ja" and "nein". | `panels/table/index.tsx:1148` | low | S | no |
| W-23 | all | `contact-empty-light.png` | "Nothing to show" has six forms: a centred sentence (15 types), a dash (stat), an empty axis with a legend (bar), bare headings (table), "0 Dokumente." with a hint (documents), tools without a drawing (schema, network, hierarchy), and a sign with heading, sentence and button (path). The board gives one form for all states (Panels, frame 3: sign, one sentence heading, one sentence, at most two actions). | One component for every state of every type, in the board's form, with a short form for low tiles. See R2. | `panels/shared.tsx:22-24` (`EmptyPanel`), `panels/panels.css:189-206` (`.panel-empty`), `features/dashboards/dashboards.css:1281` (`.panel-state`), `panels/stat/index.tsx:198`, `panels/bar/index.tsx:425`, `panels/path/PathPanel.tsx:140` | high | M | yes |
| W-24 | every type with a legend | `contact-crowded-dark.png` | A legend under the drawing ends after three lines (`--size-legend-max: 4.5rem`) and scrolls, with nothing that says so: twelve series look like three. | The third line ends with "+9 weitere" (opens the whole legend), or the last visible line fades; see R3. | `panels/viz.css:190-193`, `styles/tokens.css:621` | medium | M | no |
| W-25 | the card | `contact-small-light.png` (trace) | The menu button is always visible on a trace panel: the rule that keeps it while a menu is open looks for any `aria-expanded="true"` in the card, and the waterfall's open rows have it. | Only the header's own buttons count. | `features/dashboards/dashboards.css:961-970` (`:has([aria-expanded="true"])`) | low | S | no |
| W-26 | chart types | `contact-typical-light.png` | The plots do not share a frame: the time series leaves 50 to 80 px empty above its plot, the bar chart and the histogram start at the header; the XY chart draws a frame and vertical lines, all others horizontal lines only. | One inset on all four sides and one grid (horizontal lines, no frame; vertical lines only where both axes are numbers, as a lighter step). See R6. | `panels/timeseries/layout.ts`, `panels/xy/XYChart.tsx`, `panels/bar/index.tsx` | low | M | yes |
| W-27 | stat, gauge, bargauge | `contact-typical-light.png` | The same kind of number has three sizes in one row of tiles: the gauge's value grows with the tile (70 px in a large one), the stat's stays at 20 px in the same tile, the bar gauge's is 20 px bold beside 13 px names. | One scale of value sizes (the bar gauge has `data-value-size` md, lg, xl) used by all three, chosen by the room. | `panels/viz.css:477-492`, `:693-701`, `panels/stat/index.tsx:100-153` | low | M | yes |
| W-28 | histogram, heatmap | `contact-typical-light.png` | Bucket edges are the raw division of the range: "43 92,6 142,2 191,8 241,4 291", rows "269,3 – 286,4". (The cut last name is PANELS-25.) | Edges on round numbers (50, 100, 150 …), as the value axes do. | `panels/histogram/index.tsx`, `panels/heatmap/index.tsx` | low | M | no |
| W-29 | text, document | `contact-small-light.png` | Headings break inside a word in a narrow tile ("Schichtübergab e", "Betriebshandbu ch"). | Hyphenate by language (`hyphens: auto`), break anywhere only for strings without a break point. | `panels/viz.css:986` (`overflow-wrap: anywhere`) | low | S | no |
| W-30 | network, hierarchy | `W-07-network-tools-fill-the-tile.png` | Loading is a counter at the left with "Abbrechen" ("0 Knoten · 0 Kanten · 21,6 s"), every other type shows the grey placeholder. The counter is decided (board Graph087); its place is not: left and under the top, where the others are centred. | The reading card centred like the other states. | `panels/graph/GraphPanelParts.tsx` | low | S | no |
| W-31 | the card, phone | `W-31-phone-smallest-tiles.png` | On a phone every tile is as wide as the screen but keeps its grid height: a tile two rows high is a title with an empty strip of 20 px; the stat's value is gone. | A least height for a tile on the phone (header plus one value line), or tiles of two rows join the row of the next. | `features/dashboards/dashboards.css:1650-1653` (the phone's `.panel-card`), `features/dashboards/DashboardGrid.tsx` | medium | S | yes |
| W-32 | histogram | `contact-crowded-dark.png` | Eight fields are drawn as eight sets of needles in each bucket: no shape can be read. | From three fields on, combine by default and say so, or stack; the option "combine" exists. | `panels/histogram/index.tsx` (`combine`) | low | S | no |
| W-33 | chart types | `contact-units-dark.png` | Large numbers are shortened without a unit ("60 k") and written out with one ("60.000 €"), on the same axis of the same data. | One rule for both (short form with the unit: "60 Tsd. €" or "60 k €"), decided in the glossary. | `panels/fieldConfig/units.ts`, `panels/axis.ts` | low | S | no |

## One rule for several types

These are preferred over single fixes: each closes several findings and keeps the next panel type
in the family without extra work.

- **R1, size steps.** One helper (next to `useElementSize`) answers, from the room a drawing
  gets, which step it draws: full, no legend, no axis names, bare mark. Every chart type asks it
  instead of deciding alone. Closes W-01, W-10 and the small-tile parts of W-02, W-03, W-04, W-18.
- **R2, one state.** One component for "nothing to show" and for failures, in the board's form
  (Panels, frame 3), with a short form for low tiles (sign and heading; the rest in the tooltip
  and the menu) and no way to grow over the header. Every panel returns it for an empty answer;
  no type draws an empty axis or bare headings. Closes W-05, W-23 and the empty parts of W-20,
  W-21, W-22, W-30.
- **R3, one legend.** The shared legend (`fieldConfig/Legend.tsx`) says when entries are hidden,
  sets values in columns without repeating their names, and names threshold steps for types
  coloured by thresholds. Closes W-13, W-16, W-24.
- **R4, tools stay out of the tile.** A panel's own controls (graph tools, map switch, trace
  search, schema search, the documents hint) are not part of the dashboard tile at rest: they
  show on hover or focus over the drawing, or from a least height on, and always in the View
  panel. The drawing goes to the card's edges; no bordered box inside the card. Closes W-06, W-07,
  W-09 and parts of W-19, W-21. Needs one board (the dashboard form of graph, map and trace)
  before any build.
- **R5, names.** One way to shorten a name: at most 40 % of the row for a name column, an
  ellipsis in the middle when the names of a set share their start, the whole name in the title,
  and never an ellipsis inside a number. Closes W-03, W-15, W-18 and the name parts of W-02, W-17.
- **R6, one plot frame.** One inset, one grid, ticks by the height, round bucket edges, one rule
  for short numbers. Closes W-26, W-28, W-33 and the tick part of W-18.
- **R7, colours.** The series palette checked on thin lines and in dark against the danger red,
  with a rule for more than eight parts; state fills one step calmer. Closes W-11, W-12, W-14.

## Fix packages by files

| Package | Findings | Files | Size | Before building |
|---|---|---|---|---|
| A, card and states (R2) | W-05, W-23, W-25, W-31, empty parts of W-20 to W-22, W-30 | `features/dashboards/PanelCard.tsx`, `PanelProblem.tsx`, `dashboards.css`, `panels/shared.tsx`, `panels/panels.css`, one line each in the panels that return their own empty form | M | owner sees the one state in its two heights |
| B, size steps and plot frame (R1, R6) | W-01, W-10, W-18, W-26, W-28, W-33 | `panels/useElementSize.ts` (new helper beside it), `valueAxis.tsx`, `categoryAxis.ts`, `timeseries/ChartShell.tsx`, `timeseries/layout.ts`, `bar/`, `xy/`, `trend/`, `histogram/`, `heatmap/` | M to L | W-26 and W-33: approved 2026-12-31 |
| C, legend (R3) | W-13, W-16, W-24 | `panels/fieldConfig/Legend.tsx`, `panels/viz.css`, `panels/state/index.tsx`, `panels/piechart/index.tsx` | M | W-16: approved 2026-12-31 |
| D, single values (R5 in part) | W-02, W-03, W-04, W-27 | `panels/stat/index.tsx`, `panels/gauge/index.tsx`, `panels/bargauge/index.tsx`, `panels/viz.css` (gauge, bargauge, stat) | M | W-27: approved 2026-12-31 |
| E, documents family | W-19, W-20, W-21, W-22, W-29 | `panels/documents/`, `panels/schema/`, `panels/distribution/`, `panels/table/index.tsx`, `documents/documents.css`, `panels/viz.css:986` | S | no |
| F, tools out of the tile (R4) | W-06, W-07, W-08, W-09, W-17, W-30 | `panels/graph/` (toolbar, body, legend, `graph.css`), `panels/map/MapPanel.tsx`, `map.css`, `panels/trace/` | L | a board first, then the owner |
| G, colours (R7) | W-11, W-12, W-14, W-32 | `styles/tokens.css:74-81`, `panels/timeseries/styles.test.ts`, `panels/viz.css` (state rows), `panels/fieldConfig/seriesColor.ts` | S | approved 2026-12-31; the visual baselines of every chart change |

Order by what a stranger sees first: A and B (every dashboard with small tiles or a failed
source), then D and C, E, G; F after its board. A to E change no approved board. Packages B, C and
G change most chart pictures of the visual comparison at once and should not run beside each
other.

## Not checked

- Themes other than light and dark (Papier, Kalzit, Graphit, Nacht, high contrast) and forced
  colours.
- English texts; widths other than 1280, 2560 and 390 px (3440, 820, 360).
- Edit mode (selected card, handles, resize grip), the View panel, the panel editor's preview,
  Explore, public links, snapshots and report PDFs: the same panels in other frames.
- Hover and focus beyond the first large tile of each type at 1280 px; touch; keyboard reading
  of charts; cross-filter selection (board CrossFilter092) and its marks in the panels.
- Live panels, a refresh that fails after a good answer ("Stand 09:41"), a partly failed panel
  (one of two queries), the wrong-shape state on purpose, alert marks, annotations, data links,
  a panel's own time range, library and linked panels, transparent panels, repeated panels and
  rows.
- Options away from the defaults except those the fixed data needs (legend on the right or as a
  table, stacked bars, donut labels, vertical bar gauges, table cell styles beyond three, map
  layers other than points, map images, graph layouts other than the default, explorer mode).
- Panel types of plugins.
- Very large results (the graph levels of board Graph087, tables of thousands of rows) and odd
  values (the bug hunt covers those).
- The network panel with forced names (`labels: "always"`) piles its names on top of each other in
  the picture; that is the fixed data's choice, not the default, and is not a finding.
