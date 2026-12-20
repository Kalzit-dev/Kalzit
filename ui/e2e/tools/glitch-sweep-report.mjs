#!/usr/bin/env node
/**
 * Turns a glitch sweep (glitch-rules.spec.ts run with `KALZIT_GLITCH_SWEEP=<folder>`) into the
 * findings file and the seed of `e2e/glitch-rules.known.json`:
 *
 *   KALZIT_GLITCH_SWEEP=<ci-folder>/glitch-sweep npx playwright test \
 *     -c e2e/playwright.config.ts --project chromium --grep @glitch
 *   node e2e/tools/glitch-sweep-report.mjs <ci-folder>/glitch-sweep \
 *     ../docs/quality/ui/glitch-sweep-2026-12-15.md e2e/glitch-rules.known.json 2026-12-15
 *
 * One row per rule and element (the pages, opened states, widths and themes it shows on listed
 * in the row), ids GS-1.., grouped into fix batches by area (one batch, one fix pull request). Every
 * page and width a row covers becomes an entry of the known list with the row's id.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, out, list, date] = process.argv.slice(2);
if (dir === undefined || out === undefined || list === undefined || date === undefined) {
  process.stderr.write(
    "usage: glitch-sweep-report.mjs <sweep folder> <findings.md> <known.json> <date>\n",
  );
  process.exit(2);
}

/** Left out of the spec since the sweep (VOLATILE in glitch-rules.spec.ts): the help tips. */
const VOLATILE = /help-tip/;
const findings = readdirSync(join(dir, "findings"))
  .filter((file) => file.endsWith(".json"))
  .flatMap((file) => JSON.parse(readFileSync(join(dir, "findings", file), "utf8")))
  .filter((one) => !VOLATILE.test(one.element) && !VOLATILE.test(one.detail));

const AREAS = [
  [/^graph/, "Graph canvas"],
  [/^trace/, "Traces"],
  [/alert|contact point|notification polic|silence/, "Alerting"],
  [/^reports?$|^report runs$|^new report$|^settings: \/admin\/(org|server)\/reports$/, "Reports"],
  [
    /^sign in|^local sign in|^register|^password link|^mail confirmation|^invitation link|^setup/,
    "Sign-in and registration",
  ],
  [/^settings: \/account|^account$|^my shares$|^chat history$/, "Konto"],
  [
    /^app |^apps$|^plugin|^organization plugins$|^organization apps$|^settings: \/admin\/org\/apps$/,
    "Plugins and apps",
  ],
  [
    /^settings: \/admin\/org|^team$|^teams$|^role$|^roles$|^members$|^add member$|^organization |^service accounts$|^audit log$|^provisioning$|^shares$/,
    "Verwaltung (organization)",
  ],
  [
    /^settings: |settings$|^users$|^organizations$|^instances$|^usage$|^server audit log$|^updates$|^AI administration$|^backup|^cors|registration|^administration$|^outbound connections$|^settings (search|transfer)$/,
    "Verwaltung (server)",
  ],
  [
    /data source|^explore|saved analys|^analyses trash$|^ask$|^import report$|^grafana import$/,
    "Data sources and Explore",
  ],
  [/dashboard|panel|playlist|snapshot|public|share dialog|library/, "Dashboards and panels"],
  [/^help: /, "Handbook and help"],
];
const areaOf = (page) => AREAS.find(([pattern]) => pattern.test(page))?.[1] ?? "Shell and Start";

const SEVERITY = {
  overlap: "high",
  "outside-frame": "high",
  "text-clipped": "medium",
  "ring-partial": "medium",
  "scroll-in-scroll": "medium",
  "double-frame": "medium",
  "stray-close": "medium",
  "pane-too-tall": "low",
  "edge-misaligned": "low",
  "controls-wrap": "low",
};
/** Glitches the owner reported by eye on 2026-12-15: high whatever the rule. */
const OWNER = /time-picker__search|graph-quick|graph__details/;
const FIX = {
  "scroll-in-scroll":
    "Let one of the two scroll: give the inner box its natural height or stop the outer one from scrolling; where nesting is meant, mark it `data-scroll-nested` with the reason",
  "ring-partial":
    "Draw the ring on the field's box (`:has(:focus-visible)` on the wrapper) and none on the inner input, so it goes round icon and input",
  "double-frame":
    "Drop the box's frame (or the control's), or give the box even room; a lone control needs no second frame",
  overlap: "Give the siblings room (gap, `min-width: 0`, wrap) so they no longer lie on each other",
  "text-clipped":
    "Let the text wrap, or cut it with `text-overflow: ellipsis` and the whole text in a title",
  "outside-frame":
    "Keep it inside: size it to its frame (max-width/max-height), or place the popup so it flips into the viewport and out of the clipping box",
  "pane-too-tall":
    "Let the pane take its content's height (`align-self: start`, no stretch), or mark it `data-layout-fill` with the reason it fills",
  "edge-misaligned":
    "Start the controls on the text's edge (no inline padding of ghost controls at the start), or indent the text the same",
  "stray-close":
    "Move Close into the title as the X (one Close per dialog, owner decision of 2026-12-04); keep only real actions in the footer",
  "controls-wrap":
    "Keep short labels on one line and give the group room (or stack it as a list on narrow panes)",
};

/** The fix for a row: a scroller that lets hidden texts out needs to hold them, not to stop scrolling. */
const fixOf = (row) =>
  row.rule === "scroll-in-scroll" && row.detail.startsWith("lets ")
    ? "Make the scroller the hidden texts' containing block (`position: relative` on it, or on the row that holds the text), so they stay inside it"
    : FIX[row.rule];

const rows = new Map();
for (const one of findings) {
  const key = `${one.rule} ${one.element}`;
  let row = rows.get(key);
  if (row === undefined) {
    row = {
      rule: one.rule,
      element: one.element,
      states: new Set(),
      plain: false,
      pages: new Map(),
      detail: one.detail,
      shot: one.shot,
    };
    rows.set(key, row);
  }
  let at = row.pages.get(one.page);
  if (at === undefined) {
    at = { widths: new Set(), themes: new Set() };
    row.pages.set(one.page, at);
  }
  if (one.state === "") row.plain = true;
  else row.states.add(one.state);
  at.widths.add(one.width);
  at.themes.add(one.theme);
}

const sortedRows = [...rows.values()]
  .map((row) => {
    const areas = new Set([...row.pages.keys()].map(areaOf));
    return { ...row, area: areas.size === 1 ? [...areas][0] : "Shared: shell and kit components" };
  })
  .sort(
    (a, b) =>
      a.area.localeCompare(b.area) ||
      a.rule.localeCompare(b.rule) ||
      a.element.localeCompare(b.element),
  );
sortedRows.forEach((row, index) => {
  row.id = `GS-${index + 1}`;
  row.severity = OWNER.test(row.element) || OWNER.test(row.detail) ? "high" : SEVERITY[row.rule];
});

/** A screenshot's place without the machine's own folders (the repository is public). */
const shotPath = (shot) =>
  `<ci-folder>/glitch-sweep/shots/${shot.replaceAll("\\", "/").split("/").pop()}`;
const cell = (text) => String(text).replaceAll("|", "\\|").replaceAll("\n", " ");
const list3 = (items, more = 4) =>
  items.length <= more
    ? items.join("; ")
    : `${items.slice(0, more).join("; ")}; and ${items.length - more} more`;
const byArea = new Map();
for (const row of sortedRows) {
  if (!byArea.has(row.area)) byArea.set(row.area, []);
  byArea.get(row.area).push(row);
}

const perRule = {};
const rowsPerRule = {};
for (const one of findings) perRule[one.rule] = (perRule[one.rule] ?? 0) + 1;
for (const row of sortedRows) rowsPerRule[row.rule] = (rowsPerRule[row.rule] ?? 0) + 1;

const lines = [];
lines.push(`# Glitch sweep ${date}`);
lines.push("");
lines.push(
  "The glitch rules of `ui/e2e/support/glitch-rules.ts` (owner decision of 2026-12-15) run by " +
    "`ui/e2e/glitch-rules.spec.ts` over every page of the sweep's list and the opened states of " +
    "`ui/e2e/support/glitch-states.ts`, at 360, 900, 1280, 1500 and 2560 px, light and dark, with " +
    "each page's menus, pickers and popovers opened at 360 and 1280 px. Every row below is on " +
    "`ui/e2e/glitch-rules.known.json` (by page and width, reason = the row's id), so the gate " +
    "passes today and fails on any new glitch; a fix removes its entries. Pictures (the found " +
    "elements outlined in magenta) are in `<ci-folder>/glitch-sweep/shots/`.",
);
lines.push("");
lines.push(
  "One row per rule and element; it names the pages, the opened states, the widths and the themes",
);
lines.push("it shows on (a fix of the element fixes the row).");
lines.push(
  "Severity: high = the owner saw it, or overlap and outside-frame (something cannot be read or",
);
lines.push("reached); medium = visibly wrong; low = untidy.");
lines.push("");
lines.push("## Counts");
lines.push("");
lines.push("| Rule | Findings (page, state, width, theme) | Rows |");
lines.push("|---|---|---|");
for (const rule of Object.keys(SEVERITY)) {
  lines.push(`| ${rule} | ${perRule[rule] ?? 0} | ${rowsPerRule[rule] ?? 0} |`);
}
lines.push(`| all | ${findings.length} | ${sortedRows.length} |`);
lines.push("");
lines.push("## The owner's cases of 2026-12-15");
lines.push("");
/** A case fixed on main after the rule caught it: what it was and where it was fixed. */
const fixedOnMain = new Map([
  [
    "time-picker__search",
    "caught as ring-partial on `div.time-picker__search > input.input` (Add pane, time picker, " +
      "18 pages and states, all widths) before #684 (one search field in the Add pane and time " +
      "picker) reached main; fixed there, its entries are gone from the known list",
  ],
  [
    "graph-quick > button",
    "caught as double-frame and ring-partial on `div.graph-quick > button.button.button--ghost` " +
      "(graph canvas and the open pane, all widths) before #689 (quick action sheet in one pane " +
      "pattern) reached main; fixed there, its entries are gone from the known list",
  ],
  [
    "graph-quick__sheet graph-quick__actions",
    "caught as controls-wrap, edge-misaligned, pane-too-tall and stray-close on " +
      "`section.graph-quick__sheet` and its Close before #689 reached main; fixed there, its " +
      "entries are gone from the known list",
  ],
]);
const cases = [
  [
    "the dashboard Add pane's search: ring on the input only, icon and frame outside",
    /time-picker__search/,
  ],
  ['the graph canvas\' "Most important nodes" chip in an extra box', /graph-quick > button/],
  [
    'the "Most important nodes" pane (height, edges, wrapping, Close)',
    /graph-quick__sheet|graph-quick__actions/,
  ],
];
for (const [what, pattern] of cases) {
  const ids = sortedRows
    .filter((row) => pattern.test(row.element))
    .map((row) => `${row.id} (${row.rule})`);
  const fixed = [...fixedOnMain].find(([part]) => pattern.test(part))?.[1];
  const found = ids.length === 0 ? (fixed ?? "not caught") : ids.join(", ");
  lines.push(`- ${what}: ${found}.`);
}
lines.push("");
lines.push("## Reading the rows");
lines.push("");
lines.push(
  '- `scroll-in-scroll` against "the page": the document itself scrolls behind the app\'s own ' +
    "scrolling main area (or behind an open popup), so a wheel moves two things.",
);
lines.push(
  "- `edge-misaligned` and `controls-wrap` are low: untidy, never broken. The two largest rows " +
    "(the sidebar's Pin button against the Pinned heading, the settings list's links against " +
    "their group headings) repeat on every page: one fix each.",
);
lines.push(
  "- Rules with no rows (overlap, clipped text) found nothing on main once visually hidden " +
    "elements (skip links, table heads for screen readers) and layered cards were left out; " +
    "they now guard against new cases.",
);
lines.push(
  "- Help tips are left out of the rules (they show by what the shared test account has seen, " +
    "so they differ from run to run). The sweep saw one there: at 360 px the Explore tip's " +
    "buttons wrap under its text and start 15 px left of it.",
);
lines.push(
  "- Fixed with the rules: with many data sources the Start page's source list made the page " +
    "scroll behind the main area (a row's hidden status text was not anchored in its row). " +
    "A list in a popup or dialog over the page that keeps its scrolling to itself " +
    "(`overscroll-behavior: contain`, as the select and the command palette do) is not a " +
    "scroll in scroll.",
);
lines.push("");
lines.push("## Fix batches");
lines.push("");
lines.push("| Batch | Area | Rows | High | Medium | Low |");
lines.push("|---|---|---|---|---|---|");
let batch = 0;
const batchOf = new Map();
for (const [area, areaRows] of byArea) {
  batch += 1;
  batchOf.set(area, `FB-${batch}`);
  const count = (level) => areaRows.filter((row) => row.severity === level).length;
  lines.push(
    `| FB-${batch} | ${area} | ${areaRows[0].id} to ${areaRows.at(-1).id} (${areaRows.length}) | ${count("high")} | ${count("medium")} | ${count("low")} |`,
  );
}
lines.push("");
for (const [area, areaRows] of byArea) {
  lines.push(`## ${batchOf.get(area)}: ${area}`);
  lines.push("");
  lines.push(
    "| Id | Route and state | Width and theme | Rule | Element | Severity | Proposed fix | Screenshot | Status |",
  );
  lines.push("|---|---|---|---|---|---|---|---|---|");
  for (const row of areaRows) {
    const pages = [...row.pages.keys()].sort();
    const widths = [...new Set([...row.pages.values()].flatMap((at) => [...at.widths]))].sort(
      (a, b) => a - b,
    );
    const themes = [...new Set([...row.pages.values()].flatMap((at) => [...at.themes]))]
      .sort()
      .reverse();
    const states = [...row.states].sort();
    const opened = states.length === 0 ? "" : `; ${row.plain ? "also " : ""}${list3(states, 3)}`;
    const where = `${list3(pages)}${opened}`;
    lines.push(
      `| ${row.id} | ${cell(where)} | ${widths.join(", ")}; ${themes.join(", ")} | ${row.rule} | \`${cell(row.element)}\`: ${cell(row.detail)} | ${row.severity} | ${cell(fixOf(row))} | \`${cell(shotPath(row.shot))}\` | not fixed; ${batchOf.get(area)} |`,
    );
  }
  lines.push("");
}
writeFileSync(out, `${lines.join("\n")}`);

const keyOf = (one) => `${one.page} @${one.width} ${one.rule} ${one.element}`;
const entries = new Map();
for (const row of sortedRows) {
  for (const [page, at] of row.pages) {
    for (const width of at.widths) {
      const entry = {
        page,
        width,
        rule: row.rule,
        element: row.element,
        reason: `seed ${date} (${row.id}); ${row.detail}`,
      };
      if (!entries.has(keyOf(entry))) entries.set(keyOf(entry), entry);
    }
  }
}
const known = [...entries.values()].sort((a, b) =>
  keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0,
);
writeFileSync(list, `${JSON.stringify(known, null, 2)}\n`);
process.stdout.write(
  `${findings.length} findings, ${sortedRows.length} rows in ${byArea.size} batches; ${known.length} known entries\n`,
);
for (const rule of Object.keys(SEVERITY)) {
  process.stdout.write(
    `  ${rule}: ${perRule[rule] ?? 0} findings, ${rowsPerRule[rule] ?? 0} rows\n`,
  );
}
