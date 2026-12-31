import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, type Locator, type Page } from "@playwright/test";
import { Api, fixturesDir, unique } from "../support/api";
import { t } from "../support/i18n";

export type Model = Record<string, unknown>;
export interface PanelModel {
  id: string;
  type: string;
  options: Record<string, unknown>;
  fieldConfig: {
    defaults?: Record<string, unknown>;
    overrides?: { matcher: Record<string, unknown>; properties: Record<string, unknown> }[];
  };
  transformations?: Record<string, unknown>[];
}

export const HOUR = 3_600_000;
const sqlTime = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace("Z", "");

/** A database of odd values, written once per worker. */
export function oddDatabase(): string {
  const file = join(fixturesDir(), `odd-${process.pid}-${Math.random().toString(36).slice(2)}.db`);
  const db = new DatabaseSync(file);
  const now = Date.now();
  try {
    db.exec(`
      CREATE TABLE waves (ts DATETIME NOT NULL, a REAL, b REAL);
      CREATE TABLE nanos (ts DATETIME NOT NULL, v REAL);
      CREATE TABLE kinds (day DATETIME, name TEXT, big REAL, small REAL, neg INTEGER, flag BOOLEAN, note TEXT);
      CREATE TABLE noise (ts DATETIME NOT NULL, v REAL);
      CREATE TABLE clock (ts DATETIME NOT NULL, state TEXT);
      CREATE TABLE tenths (v REAL);
      CREATE TABLE gaps (ts DATETIME NOT NULL, v REAL);
    `);
    const wave = db.prepare("INSERT INTO waves VALUES (?, ?, ?)");
    for (let i = 0; i < 60; i++) {
      wave.run(sqlTime(now - 5 * HOUR + i * 240_000), 10 + i, 200 - i);
    }
    const nano = db.prepare("INSERT INTO nanos VALUES (?, ?)");
    nano.run(sqlTime(now - 2 * HOUR), 1.7e18);
    nano.run(sqlTime(now - HOUR), 1.7e18 + 256);
    const noisy = db.prepare("INSERT INTO noise VALUES (?, ?)");
    noisy.run(sqlTime(now - 2 * HOUR), 0.3);
    noisy.run(sqlTime(now - HOUR), 0.1 + 0.2);
    const clock = db.prepare("INSERT INTO clock VALUES (?, ?)");
    for (const day of ["2026-03-26", "2026-03-29", "2026-10-22", "2026-10-25"]) {
      clock.run(`${day} 01:30:00`, "ok");
      clock.run(`${day} 03:30:00`, "down");
    }
    const kind = db.prepare("INSERT INTO kinds VALUES (?, ?, ?, ?, ?, ?, ?)");
    kind.run("2026-03-01 10:00:00", "alpha", 1234.5, 0.0000001, -5, 1, null);
    kind.run("2026-04-02 11:30:00", "beta", 2.5, 0.25, 0, 0, "");
    kind.run("2027-05-03 12:45:00", "gamma", 1000000, 3, 7, 1, "x");
    const tenth = db.prepare("INSERT INTO tenths VALUES (?)");
    for (const v of [0.1, 0.2, 0.3, 0.3, 0.4, 0.5, 0.6, 0.6, 0.6, 0.7]) tenth.run(v);
    const gap = db.prepare("INSERT INTO gaps VALUES (?, ?)");
    for (let i = 0; i < 40; i++) {
      if (i > 15 && i < 25) continue;
      gap.run(sqlTime(now - 5 * HOUR + i * 300_000), i % 7 === 3 ? null : i);
    }
  } finally {
    db.close();
  }
  return file;
}

export async function oddSource(): Promise<string> {
  const owner = await Api.owner();
  try {
    return await owner.createSqliteSource(unique("Odd"), oddDatabase());
  } finally {
    await owner.dispose();
  }
}

export const target = (datasourceId: string, sql: string, refId = "A") => ({
  refId,
  datasourceId,
  query: { sql },
});

export async function board(panels: Model[]): Promise<string> {
  const owner = await Api.owner();
  try {
    return await owner.createDashboard({
      schemaVersion: 2,
      title: unique("Hunt"),
      timeRange: { from: "now-6h", to: "now" },
      variables: [],
      panels: panels.map((p, i) => ({
        title: String(p.id),
        grid: { x: (i % 2) * 12, y: Math.floor(i / 2) * 8, w: 12, h: 8 },
        ...p,
      })),
    });
  } finally {
    await owner.dispose();
  }
}

export async function stored(id: string, panel: string): Promise<PanelModel> {
  const owner = await Api.owner();
  try {
    const answer = await owner.context.get(`/api/orgs/${owner.orgId}/dashboards/${id}`);
    const body = (await answer.json()) as { model: { panels: PanelModel[] } };
    const found = body.model.panels.find((p) => p.id === panel);
    if (found === undefined) throw new Error(`panel ${panel} is not stored`);
    return found;
  } finally {
    await owner.dispose();
  }
}

export const preview = (page: Page) => page.locator(".panel-editor__preview");
export const pane = (page: Page) => page.locator(".options-pane__list");

export async function openEditor(page: Page, id: string, panel: string): Promise<void> {
  await page.goto(`/dashboards/${id}/panels/${panel}/edit`);
  await expect(preview(page)).toBeVisible();
  await expect(pane(page)).toBeVisible();
  await expandAll(page);
}

/** Opens every group and section of the options pane. */
export async function expandAll(page: Page): Promise<void> {
  await pane(page).evaluate((root) => {
    for (const b of root.querySelectorAll<HTMLElement>(
      '.disclosure-section__toggle[aria-expanded="false"]',
    )) {
      b.click();
    }
  });
  await page.waitForTimeout(100);
  await pane(page).evaluate((root) => {
    for (const d of root.querySelectorAll("details")) d.open = true;
  });
}

export async function saveFromEditor(page: Page): Promise<void> {
  await page.getByRole("button", { name: t("dashboards.editor.saveDashboard") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.save.title") });
  await dialog.getByRole("button", { name: t("dashboards.save.submit"), exact: true }).click();
  await expect(dialog).toBeHidden();
}

export async function typeOver(page: Page, field: Locator, text: string): Promise<void> {
  await field.click();
  await page.keyboard.press("ControlOrMeta+A");
  await field.pressSequentially(text, { delay: 40 });
}

export interface Control {
  key: string;
  kind: string;
  value: string;
  min: string;
  max: string;
}

/** Every control of the options pane with its place, label and value; marks each for a locator. */
export async function controls(page: Page): Promise<Control[]> {
  return pane(page).evaluate((root) => {
    const seen = new Map<string, number>();
    const out: { key: string; kind: string; value: string; min: string; max: string }[] = [];
    const all = root.querySelectorAll<HTMLElement>(
      'input, textarea, button[role="combobox"], [role="switch"]',
    );
    for (const el of all) {
      const input = el as HTMLInputElement;
      const type =
        el.getAttribute("role") === "combobox" && el.tagName === "BUTTON"
          ? "select"
          : el.tagName === "TEXTAREA"
            ? "text"
            : input.type;
      const path: string[] = [];
      for (let d = el.parentElement; d !== null && d !== root; d = d.parentElement) {
        if (d.tagName === "DETAILS") path.unshift(d.querySelector("summary")?.textContent ?? "");
        if (d.tagName === "FIELDSET") path.unshift(d.querySelector("legend")?.textContent ?? "");
        const toggle = d.querySelector(":scope > * .disclosure-section__toggle");
        if (d.classList.contains("option-group")) path.unshift(toggle?.textContent ?? "");
      }
      const byId = (el.getAttribute("aria-labelledby") ?? "")
        .split(" ")
        .map((x) => (x === "" ? "" : (document.getElementById(x)?.textContent ?? "")))
        .join(" ")
        .trim();
      const label =
        byId || (el.getAttribute("aria-label") ?? "") || (input.labels?.[0]?.textContent ?? "");
      const base = `${path.join(" > ")} | ${label}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const key = n === 0 ? base : `${base} #${n + 1}`;
      el.setAttribute("data-hunt", key);
      const value =
        type === "checkbox" || type === "radio"
          ? String(input.checked)
          : (el.getAttribute("role") === "switch" && type === "submit"
              ? String(el.getAttribute("aria-checked"))
              : type === "select"
                ? (el.getAttribute("value") ?? "")
                : input.value);
      out.push({ key, kind: type, value, min: input.min ?? "", max: input.max ?? "" });
    }
    return out;
  });
}

export const control = (page: Page, key: string) =>
  pane(page).locator(`[data-hunt=${JSON.stringify(key)}]`);

export const formValues = (list: Control[]) =>
  Object.fromEntries(list.map((c) => [c.key, c.value]));

/** What differs between two pictures of the form. */
export function differences(
  before: Record<string, string>,
  after: Record<string, string>,
): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys]
    .filter((k) => before[k] !== after[k])
    .map((k) => `${k}: ${before[k] ?? "(not there)"} -> ${after[k] ?? "(not there)"}`);
}

/** Reads a chart's items out with the keyboard, as "label, name: value" lines. */
export async function readout(page: Page, chart: Locator, max = 40): Promise<string[]> {
  await chart.focus();
  await page.keyboard.press("Home");
  const status = chart.getByRole("status");
  await expect(status).not.toHaveText("");
  const out: string[] = [];
  for (let i = 0; i < max; i++) {
    const text = (await status.textContent()) ?? "";
    if (out.at(-1) === text) break;
    out.push(text);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(30);
  }
  return out;
}
