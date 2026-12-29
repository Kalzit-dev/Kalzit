import type { Locator, Page } from "@playwright/test";
import { Api, SQL, unique } from "./support/api";
import { t } from "./support/i18n";
import { readRouteSeed } from "./support/routeSeed";
import { expect, signInOwner, test } from "./support/test";

/**
 * Small findings of the UI test kit (docs/quality/ui/ui-testkit-2026-11-30.md and
 * ui-testkit-interactions-2026-12-01.md), each held by what a person saw: what they point at stays
 * under the pointer, side panels stay clear of the top bar, nothing scrolls sideways by accident.
 * The ones about the share link and the graph's search are in sharing.spec.ts and graph.spec.ts.
 */

const LONG_NAMES = [
  "Mecklenburg-Vorpommern, Landkreis Vorpommern-Greifswald",
  "Nordrhein-Westfalen, Rheinisch-Bergischer Kreis",
]
  .map((name, i) => `SELECT '${name}' AS land, ${(i + 1) * 1_234_567.25} AS umsatz`)
  .join(" UNION ALL ");

const MANY_ROWS =
  "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 900) SELECT i AS nr, 'Zeile ' || i AS name FROM n";

async function dashboard(panels: (sourceId: string) => unknown[], sourceId: string) {
  const owner = await Api.owner();
  const id = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Kleinigkeiten"),
    timeRange: { from: "now-6h", to: "now" },
    panels: panels(sourceId),
  });
  await owner.dispose();
  return id;
}

const target = (datasourceId: string, sql: string) => [
  { refId: "A", datasourceId, query: { sql } },
];

/** How far the element's content reaches past its own width. */
const sideways = (locator: Locator) =>
  locator.evaluate((element) => element.scrollWidth - element.clientWidth);

test("what stands beside a panel's title stays in place when the pointer brings the menu (UT-11)", async ({
  page,
  world,
}) => {
  const id = await dashboard(
    (sourceId) => [
      {
        id: "p1",
        type: "timeseries",
        title: "Umsatz der Region Nord in allen Filialen",
        description: "Netto, ohne Retouren.",
        grid: { x: 0, y: 0, w: 6, h: 8 },
        targets: target(sourceId, SQL.series),
      },
    ],
    world.sourceId,
  );
  await signInOwner(page);
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto(`/dashboards/${id}`);
  const header = page.getByRole("article").first().locator(".panel-card__header");
  const note = header.locator("> :not(.panel-card__heading, .panel-card__actions)").first();
  await expect(note).toBeVisible();
  await page.mouse.move(0, 0);
  const before = await note.boundingBox();
  await note.hover();
  await expect(header.getByRole("button", { name: /menu/i })).toBeVisible();
  const after = await note.boundingBox();
  expect(after?.x).toBe(before?.x);
});

test("a horizontal bar gauge cuts long names instead of scrolling sideways (UI-17)", async ({
  page,
  world,
}) => {
  const id = await dashboard(
    (sourceId) => [
      {
        id: "p1",
        type: "bargauge",
        title: "Umsatz",
        grid: { x: 0, y: 0, w: 6, h: 8 },
        targets: target(sourceId, LONG_NAMES),
        options: { reducer: "last", orientation: "horizontal", displayMode: "basic" },
      },
    ],
    world.sourceId,
  );
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const list = page.locator(".bargauge__list");
  await expect(list).toBeVisible();
  for (const width of [1440, 1100, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => sideways(list), { message: `${width} px` }).toBe(0);
  }
});

test("a long table's rows hold still while it scrolls (UI-20)", async ({ page, world }) => {
  const id = await dashboard(
    (sourceId) => [
      {
        id: "p1",
        type: "table",
        title: "Zeilen",
        grid: { x: 0, y: 0, w: 24, h: 14 },
        targets: target(sourceId, MANY_ROWS),
      },
    ],
    world.sourceId,
  );
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await expect(page.getByRole("cell", { name: "Zeile 1", exact: true })).toBeVisible();
  const moved = await page.evaluate(async () => {
    interface Shift extends PerformanceEntry {
      sources: { node: Node | null }[];
    }
    const box = document.querySelector(".vt");
    if (box === null) throw new Error("no table");
    const found: string[] = [];
    const note = (entries: PerformanceEntry[]) => {
      for (const entry of entries as Shift[]) {
        for (const { node } of entry.sources) {
          if (node instanceof Element && box.contains(node)) {
            found.push(`${node.tagName.toLowerCase()}.${node.className}`);
          }
        }
      }
    };
    const observer = new PerformanceObserver((list) => note(list.getEntries()));
    observer.observe({ type: "layout-shift" });
    const painted = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    for (let step = 1; step <= 20; step += 1) {
      box.scrollTop = step * 700;
      await painted();
    }
    await painted();
    note(observer.takeRecords());
    observer.disconnect();
    return [...new Set(found)];
  });
  expect(moved).toEqual([]);
});

/** Scrolls the page and answers how far the panel's upper edge is below the bar's lower one. */
async function clearOfBar(page: Page, side: Locator): Promise<number> {
  return side.evaluate(async (element) => {
    const main = document.querySelector<HTMLElement>(".shell__main");
    const bar = document.querySelector(".top-bar");
    const column = element.parentElement;
    if (main === null || bar === null || column === null) throw new Error("no page");
    // Room to scroll whatever the page holds: only the side panel's own place is in question.
    column.style.minHeight = "3000px";
    const painted = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await painted();
    main.scrollTo(0, 600);
    await painted();
    if (main.scrollTop < 500) throw new Error("the page did not scroll");
    return element.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
  });
}

test("side panels stay below the top bar while the page scrolls (UT-17, UT-16)", async ({
  page,
}) => {
  const { extras } = readRouteSeed();
  await signInOwner(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const pages: [string, string][] = [
    [`/alerting/policies/${extras.policyId}`, ".alert-editor__side"],
    [`/alerting/rules/${extras.ruleId}`, ".rule-overview__side"],
    [`/reports/${extras.reportId}`, ".report-editor__side"],
    [`/reports/${extras.reportId}/preview`, ".report-preview-page__side"],
    ["/handbook", ".hb-side"],
    [`/alerting/rules/${extras.ruleId}/edit`, ".alert-editor__side"],
  ];
  for (const [path, selector] of pages) {
    await page.goto(path);
    const side = page.locator(selector);
    await expect(side, path).toBeVisible();
    expect(await clearOfBar(page, side), `${path}: ${selector}`).toBeGreaterThanOrEqual(0);
  }
  // On the rule's page the preview's button is reachable there, not under the bar's "New".
  const run = page.getByRole("button", { name: t("alerting.preview.run"), exact: true });
  await run.focus();
  const onTop = await run.evaluate((button) => {
    const { left, top, width, height } = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  expect(onTop).toBe(true);
});

test("the panel editor's query options never widen the list of queries (UT-2, UT-15)", async ({
  page,
  world,
}) => {
  await signInOwner(page);
  for (const width of [360, 390, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/dashboards/${world.dashboardId}/panels/p1/edit`);
    const toggle = page
      .locator(".option-group__toggle")
      .filter({ hasText: t("dashboards.queryOptions.title") });
    await expect(toggle).toBeVisible();
    const past = await toggle.evaluate((element) => {
      for (let box = element.parentElement; box !== null; box = box.parentElement) {
        if (/^(auto|scroll)$/.test(getComputedStyle(box).overflowX)) {
          return box.scrollWidth - box.clientWidth;
        }
      }
      return 0;
    });
    expect(past, `${width} px`).toBe(0);
  }
  // The query editor shows the neutral ring when it has the focus.
  const text = page.locator(".cm-content").first();
  await text.focus();
  const ring = await text.evaluate((element) => {
    const editor = element.closest(".cm-editor");
    if (editor === null) throw new Error("no editor");
    const { outlineStyle, outlineWidth } = getComputedStyle(editor);
    return { outlineStyle, wide: Number.parseFloat(outlineWidth) >= 2 };
  });
  expect(ring).toEqual({ outlineStyle: "solid", wide: true });
});

test("the data source tiles tell a cut note in full (UT-19)", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/data-sources");
  const notes = page.locator(".ds-tile__note");
  await expect(notes.first()).toBeVisible();
  const missing = async () =>
    notes.evaluateAll((elements) =>
      elements
        .filter((e) => e.scrollWidth > e.clientWidth + 1 && e.getAttribute("title") === null)
        .map((e) => e.textContent),
    );
  // Every note cut, whatever the sources are called today.
  await notes.evaluateAll((elements) => {
    for (const element of elements) (element as HTMLElement).style.width = "2rem";
  });
  await expect(notes.first()).toHaveAttribute("title", /./);
  expect(await missing()).toEqual([]);
});

test("a language set by the server's environment is a disabled control (UT-20)", async ({
  page,
}) => {
  await signInOwner(page);
  await page.goto("/admin/server/appearance");
  const language = page.getByRole("combobox", {
    name: t("admin.settings.appearance.default_language.label"),
  });
  await expect(language).toBeDisabled();
});
