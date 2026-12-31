import { expect, type Page, test } from "@playwright/test";
import { t } from "../support/i18n";
import { fillQuery, startEditing } from "../support/ui";
import { keep, measure, type Ready } from "./probe";
import { readSeed } from "./seed";
import { open, rest } from "./stage";

/**
 * The few interactions a person makes most, each a fixed number of times on one page, at 4x
 * processor slowdown (SNAPPY_PROFILE=1280-4x) and in milliseconds of the reference machine: a
 * fixed script is timed next to each, as in budget.spec.ts. The number that counts is the median
 * of the rounds. It only reports; with SNAPPY_GUARD=1 a number over its limit fails. The limits
 * and the noise behind them are in docs/quality/performance/snappy-092.md.
 */
const ROUNDS = 9;
const REFERENCE_MS = 140;

const LIMITS: Record<string, number> = {
  "Open the account menu": 40,
  "Open a dialog": 50,
  "Change to a list of 300": 190,
  "Change to the alert rules": 750,
  "Refresh 20 panels: first answer": 180,
  "Choose a time range: 20 panels drawn": 750,
  "Open a panel's menu in edit mode": 100,
  "A key in the query editor": 40,
};

async function calibrate(page: Page): Promise<number> {
  return page.evaluate(() => {
    const start = performance.now();
    const values: number[] = [];
    for (let i = 0; i < 200_000; i++) values.push((i * 7919) % 10_007);
    values.sort((a, b) => a - b);
    return performance.now() - start;
  });
}

const middle = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

type Field = "first" | "final";

interface Step {
  name: string;
  field: Field;
  ready: (round: number) => Ready;
  act: (page: Page, round: number) => Promise<unknown>;
  event?: "pointerdown" | "keydown";
  /** Puts the page back, not measured. */
  back?: (page: Page) => Promise<unknown>;
}

async function guard(page: Page, step: Step): Promise<void> {
  const times: number[] = [];
  const scale: number[] = [];
  // Two rounds first that do not count: code and data of the first time are not the subject here.
  for (let round = -2; round < ROUNDS; round++) {
    const speed = Math.min(await calibrate(page), await calibrate(page));
    const sample = await measure(page, step.name, step.ready(round), () => step.act(page, round), {
      event: step.event ?? "pointerdown",
    });
    await step.back?.(page);
    await rest(page);
    const time =
      step.field === "first" ? sample.first : Math.max(sample.ready ?? 0, sample.settled ?? 0);
    if (round >= 0 && time !== null) {
      times.push(time);
      // A faster machine counts as the reference: measured, scaling up made the noise larger.
      scale.push(Math.max(1, speed / REFERENCE_MS));
    }
  }
  expect(times.length, `${step.name}: rounds measured`).toBe(ROUNDS);
  const raw = middle(times);
  const slowdown = middle(scale);
  const value = raw / slowdown;
  keep("guard", { name: step.name, field: step.field, raw, slowdown, value, times });
  process.stdout.write(
    `guard: ${step.name}: ${step.field} ${raw.toFixed(0)} ms, at the reference ${value.toFixed(0)} ms (slowdown ${slowdown.toFixed(2)}, limit ${LIMITS[step.name] ?? "none"}): ${times.map((one) => one.toFixed(0)).join(" ")}\n`,
  );
  const limit = LIMITS[step.name];
  if (process.env.SNAPPY_GUARD === "1" && limit !== undefined) {
    expect.soft(value, `${step.name} in ms of the reference machine`).toBeLessThanOrEqual(limit);
  }
}

const link = (page: Page, path: string) =>
  page.locator(`.shell__sidebar a[href="${path}"]`).first();
const close = (page: Page) => page.keyboard.press("Escape");

test("the interactions of every day answer in time", async ({ browser }) => {
  const seed = readSeed();
  const page = await open(browser, "/dashboards");
  await guard(page, {
    name: "Open the account menu",
    field: "final",
    ready: () => ({ css: '[role="menu"]' }),
    act: () => page.locator(".user-button").first().click(),
    back: close,
  });
  await guard(page, {
    name: "Open a dialog",
    field: "final",
    ready: () => ({ css: '[role="dialog"]:not(.shell__sidebar)' }),
    act: () => page.getByRole("button", { name: t("dashboards.new"), exact: true }).click(),
    back: close,
  });
  await guard(page, {
    name: "Change to a list of 300",
    field: "final",
    ready: () => ({ path: "/dashboards", css: "#main table, #main ul" }),
    act: () => link(page, "/dashboards").click(),
    back: async () => {
      await link(page, "/reports").click();
      await page.waitForURL("**/reports");
    },
  });
  await guard(page, {
    name: "Change to the alert rules",
    field: "final",
    ready: () => ({ path: "/alerting", css: "#main table" }),
    act: () => link(page, "/alerting").click(),
    back: async () => {
      await link(page, "/reports").click();
      await page.waitForURL("**/reports");
    },
  });
  await page.goto(`/dashboards/${seed.wideId}`);
  await rest(page);
  await guard(page, {
    name: "Refresh 20 panels: first answer",
    field: "first",
    ready: () => ({}),
    act: () =>
      page
        .getByRole("button", { name: t("dashboards.refresh"), exact: true })
        .first()
        .click(),
  });
  await page.locator(".time-picker__button").first().click();
  await guard(page, {
    name: "Choose a time range: 20 panels drawn",
    field: "final",
    ready: () => ({ gone: '[role="dialog"]:not(.shell__sidebar)' }),
    act: async (_page, round) => {
      await page
        .getByRole("button", {
          name: t(round % 2 === 0 ? "dashboards.time.last1h" : "dashboards.time.last24h"),
          exact: true,
        })
        .first()
        .click();
    },
    back: async () => {
      await rest(page);
      await page.locator(".time-picker__button").first().click();
    },
  });
  await close(page);
  await startEditing(page);
  await rest(page);
  await guard(page, {
    name: "Open a panel's menu in edit mode",
    field: "final",
    ready: () => ({ css: '[role="menu"]' }),
    act: () =>
      page
        .getByRole("button", { name: t("dashboards.panel.menuNamed", { title: "Panel 2" }) })
        .click(),
    back: close,
  });
  await page.goto(`/explore?source=${seed.world.sourceId}`);
  await fillQuery(page, "SELECT 1");
  await rest(page);
  await page.locator("#main .cm-content").first().click();
  await page.keyboard.press("End");
  await guard(page, {
    name: "A key in the query editor",
    field: "first",
    ready: () => ({}),
    act: () => page.keyboard.type("1"),
    event: "keydown",
  });
  await page.context().close();
});
