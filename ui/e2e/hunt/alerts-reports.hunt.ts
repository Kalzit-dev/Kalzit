import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import {
  bar,
  body,
  changeReport,
  clearToasts,
  quiet,
  random,
  readReport,
  report,
  reports,
  saveButton,
  source,
} from "./alerts-kit";

test.use({ sentinels: false });

let owner: Api;
let dashboard: string;
let title: string;
let queried: string;
test.beforeAll(async () => {
  owner = await Api.owner();
  const sourceId = await source(owner);
  title = unique("Jagd Berichte");
  dashboard = await owner.createDashboard({
    schemaVersion: 1,
    title,
    timeRange: { from: "now-6h", to: "now" },
    variables: [
      {
        name: "gebiet",
        label: "Gebiet",
        type: "custom",
        multi: true,
        options: ["Nord", "Süd", "Berlin, Mitte"],
        current: ["Nord"],
      },
    ],
    panels: [
      {
        id: "p1",
        type: "table",
        title: "Zahl",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: sourceId, query: { sql: "SELECT 5 AS n" } }],
      },
    ],
  });
});
test.beforeAll(async () => {
  const sourceId = await source(owner);
  queried = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Jagd Abfrage"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [
      {
        name: "gebiet",
        label: "Gebiet",
        type: "query",
        multi: true,
        datasourceId: sourceId,
        query: { sql: "SELECT 'Nord' UNION SELECT 'Ost' UNION SELECT 'West'" },
      },
    ],
    panels: [
      {
        id: "p1",
        type: "table",
        title: "Zahl",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: sourceId, query: { sql: "SELECT 5 AS n" } }],
      },
    ],
  });
});
test.afterAll(async () => {
  await owner.dispose();
});
test.beforeEach(({ consoleGuard }) => quiet(consoleGuard));

type Page = import("@playwright/test").Page;
const description = (page: Page) => page.getByLabel(t("reports.description"), { exact: true });
const name = (page: Page) => page.getByLabel(t("reports.name"), { exact: true });
const tab = (page: Page, key: string) =>
  page
    .getByRole("navigation", { name: t("reports.tabs") })
    .getByRole("link", { name: t(key), exact: true });

test("ALERTS-40 changes kept across a report's tabs do not overwrite a colleague's save", async ({
  page,
}) => {
  const made = await report(owner, dashboard);
  const theirs = unique("Jagd Kollege");
  await signInOwner(page);
  await page.goto(`/reports/${made.id}`);
  await description(page).fill("mein Text");
  await tab(page, "reports.tab.runs").click();
  await expect(page).toHaveURL(/\/runs$/);
  await changeReport(owner, made.id, { name: theirs });
  await tab(page, "reports.preview").click();
  await expect(page).toHaveURL(/\/preview$/);
  await expect(page.getByRole("heading", { level: 1, name: theirs })).toBeVisible();
  await tab(page, "reports.tab.settings").click();
  await expect(description(page), "control: the change was kept").toHaveValue("mein Text");
  await saveButton(page).click();
  await page.waitForTimeout(3_000);
  expect(
    (await readReport(owner, made.id)).name,
    "the colleague's new name was overwritten without a conflict",
  ).toBe(theirs);
});

test("ALERTS-41 saving a report whose dashboard did not load keeps its variables", async ({
  page,
}) => {
  const made = await report(owner, queried, { variables: { gebiet: ["Nord", "West"] } });
  await signInOwner(page);
  await page.goto(`/reports/${made.id}`);
  await description(page).fill("eins");
  await expect(page.getByLabel("Gebiet", { exact: true })).toHaveValue("Nord, West");
  await saveButton(page).click();
  await expect.poll(async () => (await readReport(owner, made.id)).description).toBe("eins");
  expect(
    (await readReport(owner, made.id)).variables,
    "control: with the dashboard loaded the values stay",
  ).toEqual({ gebiet: ["Nord", "West"] });
  await page.route(new RegExp(`/dashboards/${queried}$`), (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: "internal", message: "internal error" } },
    }),
  );
  await page.reload();
  await description(page).fill("zwei");
  await saveButton(page).click();
  await expect
    .poll(async () => (await readReport(owner, made.id)).description, {
      message: "control: the save goes through",
    })
    .toBe("zwei");
  expect(
    (await readReport(owner, made.id)).variables,
    "two values became the one text 'Nord, West', which matches nothing",
  ).toEqual({ gebiet: ["Nord", "West"] });
});

test("ALERTS-42 a value with a comma stays one value when a report is saved", async ({ page }) => {
  const made = await report(owner, dashboard, { variables: { gebiet: ["Berlin, Mitte"] } });
  await signInOwner(page);
  await page.goto(`/reports/${made.id}`);
  await expect(page.getByLabel("Gebiet", { exact: true })).toHaveValue("Berlin, Mitte");
  await description(page).fill("eins");
  await saveButton(page).click();
  await expect
    .poll(async () => (await readReport(owner, made.id)).description, {
      message:
        "the report cannot be saved any more: 'Berlin, Mitte' is sent as two values and refused",
    })
    .toBe("eins");
  expect(
    (await readReport(owner, made.id)).variables,
    "changing only the description split 'Berlin, Mitte' into two values",
  ).toEqual({ gebiet: ["Berlin, Mitte"] });
});

test("ALERTS-43 what is typed while a report is being saved stays", async ({ page }) => {
  const made = await report(owner, dashboard);
  const next = unique("Jagd Name");
  await signInOwner(page);
  await page.goto(`/reports/${made.id}`);
  await page.route(new RegExp(`/reports/${made.id}$`), async (route) => {
    if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 2_500));
    await route.fallback();
  });
  await name(page).fill(next);
  await saveButton(page).click();
  await description(page).fill("getippt beim Speichern");
  await expect(description(page), "control: the field takes the text").toHaveValue(
    "getippt beim Speichern",
  );
  await expect.poll(async () => (await readReport(owner, made.id)).name).toBe(next);
  await page.waitForTimeout(3_000);
  await expect(description(page), "the text typed during the save is gone").toHaveValue(
    "getippt beim Speichern",
  );
});

test("CHECK a double click on Create makes one report", async ({ page }) => {
  const person = await owner.createMember(unique("Rita Doppelt"), "viewer");
  const mine = unique("Jagd Doppelbericht");
  await signInOwner(page);
  await page.goto(`/reports/new?dashboard=${dashboard}`);
  await name(page).fill(mine);
  const add = page.getByLabel(t("reports.recipients.add"), { exact: true });
  await add.fill(person.name);
  await add.press("Enter");
  await bar(page)
    .getByRole("button", { name: t("reports.editor.create") })
    .dblclick();
  await expect(page).toHaveURL(/\/reports\/[^/?]+$/);
  const { items } = await body<{ items: { name: string }[] }>(
    await owner.context.get(reports(owner)),
    "reports",
  );
  expect(items.filter((item) => item.name === mine)).toHaveLength(1);
});

const ZONES = ["Europe/Berlin", "America/New_York", "Asia/Tokyo", "Pacific/Auckland", "UTC"];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

for (const seed of [11, 12, 13]) {
  test(`RANDOM report editor, seed ${seed}: the page and the server agree`, async ({ page }) => {
    test.setTimeout(300_000);
    const next = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    const made = await report(owner, dashboard);
    await signInOwner(page);
    page.on("dialog", (dialog) => void dialog.accept());
    await page.goto(`/reports/${made.id}`);
    await expect(description(page)).toBeVisible();
    const log: string[] = [];
    const saved = {
      description: "",
      kind: "daily",
      time: "06:30",
      day: 1,
      weekdays: ["mon"],
      zone: "Europe/Berlin",
    };
    let want = structuredClone(saved);
    const radio = (kind: string) =>
      page.getByRole("radio", { name: t(`reports.schedule.${kind}`), exact: true });
    for (let step = 0; step < 45; step += 1) {
      const action = pick([
        "description",
        "kind",
        "kind",
        "time",
        "day",
        "weekday",
        "weekday",
        "zone",
        "save",
        "save",
        "discard",
        "tabs",
        "reload",
      ]);
      log.push(action);
      await clearToasts(page);
      if (action === "description") {
        want.description = `Text ${step}`;
        await description(page).fill(want.description);
      } else if (action === "kind") {
        want.kind = pick(["daily", "weekly", "monthly"]);
        await radio(want.kind).click();
      } else if (action === "time") {
        want.time = `${String(Math.floor(next() * 24)).padStart(2, "0")}:${pick(["00", "05", "30", "59"])}`;
        await page.getByLabel(t("reports.schedule.time"), { exact: true }).fill(want.time);
      } else if (action === "day" && want.kind === "monthly") {
        want.day = pick([1, 15, 28, 29, 30, 31]);
        await page.getByLabel(t("reports.schedule.day"), { exact: true }).fill(String(want.day));
      } else if (action === "weekday" && want.kind === "weekly") {
        const at = Math.floor(next() * 7);
        const day = DAYS[at] as string;
        const without = want.weekdays.filter((d) => d !== day);
        if (without.length === 0) continue;
        want.weekdays = want.weekdays.includes(day) ? without : [...want.weekdays, day];
        await page
          .getByRole("group", { name: t("reports.schedule.days") })
          .getByRole("button", { name: DAY_NAMES[at], exact: true })
          .click();
      } else if (action === "zone") {
        want.zone = pick(ZONES);
        await selectOption(page.getByLabel(t("reports.schedule.zone"), { exact: true }), {
          value: want.zone,
        });
      } else if (action === "tabs") {
        await tab(page, "reports.tab.runs").click();
        await expect(page).toHaveURL(/\/runs$/);
        await page.goBack();
        await expect(description(page)).toBeVisible();
      } else if (action === "reload") {
        await page.reload();
        await expect(description(page)).toBeVisible();
        want = structuredClone(saved);
      } else if (action === "discard" && (await bar(page).count()) > 0) {
        await bar(page).getByRole("button", { name: t("common.saveBar.discard") }).click();
        want = structuredClone(saved);
      } else if (action === "save" && (await bar(page).count()) > 0) {
        const runs = page.locator(".report-editor__runs li");
        const before = await runs.allInnerTexts();
        await saveButton(page).click();
        await expect(bar(page), `seed ${seed}: ${log.join(" ")}`).toHaveCount(0);
        const stored = await readReport(owner, made.id);
        const about = `seed ${seed}: ${log.join(" ")}`;
        expect(stored.description, about).toBe(want.description);
        expect(stored.timeZone, about).toBe(want.zone);
        expect(stored.schedule.kind, about).toBe(want.kind);
        expect(stored.schedule.time, about).toBe(want.time);
        if (want.kind === "weekly") {
          expect([...(stored.schedule.weekdays ?? [])].sort(), about).toEqual(
            [...want.weekdays].sort(),
          );
        }
        if (want.kind === "monthly") expect(stored.schedule.day, about).toBe(want.day);
        const local = new Intl.DateTimeFormat("en-GB", {
          timeZone: want.zone,
          timeStyle: "short",
        }).format(stored.nextRunAt ?? 0);
        expect(local, `${about}: the server's next run is at the time of day`).toBe(want.time);
        expect(await runs.allInnerTexts(), `${about}: the runs shown before and after`).toEqual(
          before,
        );
        // The editor starts over from the stored report: fields the kind does not have are fresh.
        Object.assign(saved, structuredClone(want), {
          weekdays: want.kind === "weekly" ? [...want.weekdays] : ["mon"],
          day: want.kind === "monthly" ? want.day : 1,
        });
        want = structuredClone(saved);
      }
      expect(
        await description(page).inputValue(),
        `seed ${seed}: ${log.join(" ")}: the description on the page`,
      ).toBe(want.description);
      await expect(radio(want.kind), `seed ${seed}: ${log.join(" ")}`).toBeChecked();
      expect(
        await page.getByLabel(t("reports.schedule.time"), { exact: true }).inputValue(),
        `seed ${seed}: ${log.join(" ")}: the time on the page`,
      ).toBe(want.time);
    }
  });
}
