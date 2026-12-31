import type { Page } from "@playwright/test";
import { t } from "../support/i18n";
import { Api, unique } from "../support/api";
import { selectList } from "../support/select";
import { boltTarget, GRAPH_FIXTURE, MONGO_FIXTURE, serviceAddress } from "../support/services";
import { expect, signInOwner, test } from "../support/test";
import {
  board,
  type Control,
  control,
  controls,
  differences,
  expandAll,
  formValues,
  oddSource,
  openEditor,
  preview,
  saveFromEditor,
  stored,
  target,
} from "./panels-support";

/** Changes every option of a panel's form once, saves, opens the editor again: the same form. */

let odd = "";
let mongo = "";
let graph = "";
test.beforeAll(async () => {
  odd = await oddSource();
  const owner = await Api.owner();
  mongo = await owner.createSource(
    unique("Orders"),
    "mongodb",
    {
      hosts: serviceAddress("KALZIT_E2E_MONGODB"),
      database: MONGO_FIXTURE.database,
      user: MONGO_FIXTURE.user,
    },
    { password: MONGO_FIXTURE.password },
  );
  graph = await owner.createSource(
    unique("Shop"),
    "neo4j",
    { ...boltTarget(serviceAddress("KALZIT_E2E_NEO4J")), user: GRAPH_FIXTURE.neo4jUser },
    { password: GRAPH_FIXTURE.neo4jPassword },
  );
  await owner.dispose();
});
const DOCS = "documents";
const SHOP = "MATCH (c:Customer)-[p:PLACED]->(o)-[i:CONTAINS]->(x) RETURN c, p, o, i, x";
const TREE = "MATCH p = (:Category)-[:SUBCATEGORY]->(:Category) RETURN p";
const targetFor = (type: string, sql: string) =>
  sql === DOCS
    ? { refId: "A", datasourceId: mongo, query: { collection: "orders", pipeline: '[{"$limit":12}]' } }
    : sql === SHOP || sql === TREE
      ? { refId: "A", datasourceId: graph, query: { cypher: sql } }
      : target(odd, sql);
test.use({ viewport: { width: 1600, height: 1000 }, sentinels: false });

const SERIES = "SELECT ts AS time, a, b FROM waves ORDER BY ts";
const ROWS = "SELECT name, big, neg FROM kinds ORDER BY name";
const TYPES: [string, string][] = [
  ["documents", DOCS],
  ["document", DOCS],
  ["distribution", DOCS],
  ["schema", DOCS],
  ["map", "SELECT a AS lat, a AS lon, b FROM waves"],
  ["network", SHOP],
  ["hierarchy", TREE],
  ["path", TREE],
];

/** Options that belong to the panel's form, not links, repeat and its own time. */
const relevant = (c: Control) =>
  !c.key.includes(t("dashboards.editor.group.extras")) &&
  !c.key.endsWith(`| ${t("panels.legend.show")}`) &&
  !["file", "color", "hidden", "radio", "search"].includes(c.kind);

async function change(page: Page, c: Control): Promise<string> {
  const el = control(page, c.key);
  if (c.kind === "select") {
    const list = await selectList(el, { timeout: 5_000 });
    const options = list.getByRole("option");
    const values = await options.evaluateAll((all) =>
      all.map((o) => o.getAttribute("data-value") ?? ""),
    );
    const at = values.indexOf(c.value);
    let next = (at + 1) % values.length;
    // "Hidden" would take the options after it out of the form.
    for (let k = 0; k < values.length && values[next] === "hidden"; k++) {
      next = (next + 1) % values.length;
    }
    await options.nth(next).click();
    return values[next] ?? "";
  }
  if (c.kind === "checkbox") {
    await el.evaluate((e) => (e as HTMLElement).click());
    return "toggled";
  }
  if (c.kind === "number") {
    const min = c.min === "" ? 1 : Number(c.min);
    const max = c.max === "" ? min + 20 : Number(c.max);
    let v = Math.round((min + Math.min(max, min + 40)) / 2);
    if (/\| (Max|To|Soft maximum)\b|\bto \(px\)/.test(c.key)) v += Math.min(9, max - v);
    if (String(v) === c.value) v += 1;
    await el.fill(String(v));
    return String(v);
  }
  const text = /Break line after|Connect gaps/.test(c.key) ? "5m" : "x1";
  await el.fill(text);
  return text;
}

async function changeAll(page: Page, steps: string[]): Promise<void> {
  const done = new Set<string>();
  for (let i = 0; i < 130; i++) {
    await expandAll(page);
    const next = (await controls(page)).filter(relevant).find((c) => !done.has(c.key));
    if (next === undefined) return;
    done.add(next.key);
    const el = control(page, next.key);
    if (!(await el.isEnabled()) || !(await el.isVisible())) continue;
    try {
      steps.push(`${next.key} = ${await change(page, next)}`);
    } catch (error) {
      steps.push(`${next.key} FAILED ${String(error).slice(0, 120)}`);
      await page.keyboard.press("Escape");
    }
  }
}

const pick = (list: Control[]) => formValues(list.filter((c) => c.kind !== "search"));

for (const [type, sql] of TYPES) {
  test(`PANELS-SWEEP ${type}: every option once, saved and opened again`, async ({ page }) => {
    test.setTimeout(300_000);
    const id = await board([{ id: "p", type, targets: [targetFor(type, sql)] }]);
    await signInOwner(page);
    await openEditor(page, id, "p");
    const steps: string[] = [];
    await changeAll(page, steps);
    console.log(`HUNT sweep ${type}\n${steps.join("\n")}`);
    expect(steps.length, "options changed").toBeGreaterThan(1);
    const before = pick(await controls(page));
    const picture = (await preview(page).innerText()).trim();
    await saveFromEditor(page);
    const model = await stored(id, "p");
    console.log(`HUNT model ${type} ${JSON.stringify({ o: model.options, f: model.fieldConfig })}`);
    await openEditor(page, id, "p");
    await page.waitForTimeout(1_000);
    await expandAll(page);
    const after = pick(await controls(page));
    const found = differences(before, after);
    console.log(`HUNT diff ${type}\n${found.join("\n")}`);
    const again = (await preview(page).innerText()).trim();
    expect.soft(again, "the preview's text after opening again").toBe(picture);
    expect(found, "options that differ after saving and opening again").toEqual([]);
  });

  test(`PANELS-SWITCH ${type}: to another type and back keeps the options`, async ({ page }) => {
    test.setTimeout(300_000);
    test.skip(type === "text", "no data of its own");
    const id = await board([{ id: "p", type, targets: [targetFor(type, sql)] }]);
    await signInOwner(page);
    await openEditor(page, id, "p");
    await changeAll(page, []);
    const before = pick(await controls(page));
    const other = type === "table" ? "bar" : "table";
    const viz = page
      .locator(".options-pane .disclosure-section__toggle", {
        hasText: t("dashboards.editor.visualization"),
      })
      .first();
    if ((await viz.getAttribute("aria-expanded")) !== "true") await viz.click();
    for (const next of [other, type]) {
      const radio = page.locator(`.picker__radio[value="${next}"]`);
      if ((await radio.count()) === 0) {
        await page.locator(".picker").getByRole("checkbox").first().click();
      }
      await radio.evaluate((e) => (e as HTMLElement).click());
      await expect(radio).toBeChecked();
      await page.waitForTimeout(400);
      await expandAll(page);
    }
    const found = differences(before, pick(await controls(page)));
    console.log(`HUNT switch ${type}\n${found.join("\n")}`);
    expect(found, `options that differ after ${other} and back`).toEqual([]);
  });
}

for (const [seed, type, sql] of [
  [4711, "timeseries", "SELECT ts AS time, a, b FROM waves ORDER BY ts"],
  [4712, "bar", "SELECT name, big, neg FROM kinds ORDER BY name"],
  [4713, "table", "SELECT name, big, neg FROM kinds ORDER BY name"],
  [4714, "piechart", "SELECT name, big, neg FROM kinds ORDER BY name"],
  [4715, "xy", "SELECT a, b, a * 2 AS c FROM waves"],
  [4716, "map", "SELECT a AS lat, a AS lon, b FROM waves"],
] as const) {
  test(`PANELS-RANDOM ${type}, seed ${seed}: 45 changes in any order, saved and opened again`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    let state = seed;
    const random = (n: number) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      return Math.floor((state / 0x80000000) * n);
    };
    const id = await board([{ id: "p", type, targets: [targetFor(type, sql)] }]);
    await signInOwner(page);
    await openEditor(page, id, "p");
    const steps: string[] = [];
    for (let i = 0; i < 45; i++) {
      await expandAll(page);
      const all = (await controls(page)).filter(relevant);
      const next = all[random(all.length)] as Control;
      const el = control(page, next.key);
      if (!(await el.isEnabled()) || !(await el.isVisible())) continue;
      try {
        steps.push(`${next.key} = ${await change(page, next)}`);
      } catch (error) {
        steps.push(`${next.key} FAILED ${String(error).slice(0, 120)}`);
        await page.keyboard.press("Escape");
      }
    }
    console.log(`HUNT random ${type}\n${steps.join("\n")}`);
    const before = pick(await controls(page));
    await saveFromEditor(page);
    await openEditor(page, id, "p");
    await page.waitForTimeout(1_000);
    await expandAll(page);
    const found = differences(before, pick(await controls(page)));
    console.log(`HUNT diff ${type}\n${found.join("\n")}`);
    expect(found, "options that differ after saving and opening again").toEqual([]);
  });
}

test("PANELS-27 a small graph grouped by choice does not say it has more than 2,000 nodes", async ({
  page,
}) => {
  const id = await board([
    {
      id: "p",
      type: "network",
      targets: [targetFor("network", SHOP)],
      options: { cluster: "label" },
    },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const card = page.getByRole("article", { name: "p", exact: true });
  await expect(card).toContainText("17 nodes", { timeout: 20_000 });
  await page.waitForTimeout(1_500);
  expect(await card.innerText(), "17 nodes, grouped because the form says so").not.toContain(
    "More than 2,000 nodes",
  );
});
