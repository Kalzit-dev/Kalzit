import type { Page } from "@playwright/test";
import { unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import {
  card,
  create,
  expectFailures,
  later,
  openEditing,
  panelMenu,
  plain,
  plainModel,
  save,
  saveButton,
  shownPanels,
  stored,
  storedPanels,
  textPanel,
  widen,
} from "./dash-kit";

test.use({ viewport: { width: 1600, height: 1000 } });

/** The same numbers for the same seed (mulberry32). */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return Math.floor((((n ^ (n >>> 14)) >>> 0) / 4_294_967_296) * below);
  };
}

const undoButton = (page: Page) =>
  page.locator(".toast").getByRole("button", { name: t("common.undo") }).last();

const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );

const STEPS = 22;
for (const seed of [11, 23, 37, 41, 59, 73, 97, 101]) {
  test(`DASH-30 seed ${seed}: a random series of edits is stored as the page shows it`, async ({
    page,
  }) => {
    const id = await create({
      ...plainModel(unique(`Zufall ${seed}`)),
      panels: [
        textPanel("p1", "One", { x: 0, y: 0, w: 8, h: 6 }),
        textPanel("p2", "Two", { x: 8, y: 0, w: 8, h: 6 }),
        textPanel("p3", "Three", { x: 16, y: 0, w: 8, h: 6 }),
        textPanel("p4", "Four", { x: 0, y: 6, w: 12, h: 8 }),
      ],
    });
    page.on("dialog", (dialog) => void dialog.accept());
    await signInOwner(page);
    await openEditing(page, id);
    const next = random(seed);
    const log: string[] = [];
    let titles = 0;
    const agree = async (when: string) => {
      await settle(page);
      const model = (await stored(id)).model;
      expect(await shownPanels(page), `${when}, after: ${log.join("; ")}`).toEqual(
        storedPanels(model),
      );
    };
    const saveNow = async () => {
      if (await saveButton(page).isDisabled()) return;
      const before = (await stored(id)).version;
      await save(page);
      await expect.poll(async () => (await stored(id)).version).toBe(before + 1);
      await expect(saveButton(page), "nothing is left to save").toBeDisabled();
      await agree("saved");
    };
    for (let step = 0; step < STEPS; step += 1) {
      const panels = await shownPanels(page);
      const one = panels[next(panels.length)];
      const what = next(10);
      if (one === undefined || what === 0) {
        log.push("save");
        await saveNow();
      } else if (what <= 4) {
        const key = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"][next(4)] ?? "ArrowUp";
        const keys = what <= 2 ? key : `Shift+${key}`;
        const times = 1 + next(4);
        log.push(`${keys} x${times} on ${one.id}`);
        await card(page, one.id).locator(".panel-card__handle").focus();
        for (let n = 0; n < times; n += 1) await page.keyboard.press(keys);
      } else if (what === 5 && panels.length < 9) {
        const undo = next(2) === 0;
        log.push(`duplicate ${one.id}${undo ? " and undo" : ""}`);
        await panelMenu(page, one.id, /^Duplicate “/);
        await expect.poll(async () => (await shownPanels(page)).length).toBe(panels.length + 1);
        if (undo) {
          await undoButton(page).click();
          await expect.poll(async () => (await shownPanels(page)).length).toBe(panels.length);
          expect
            .soft(await shownPanels(page), `Undo of a duplicate: ${log.join("; ")}`)
            .toEqual(panels);
        }
      } else if (what === 6 && panels.length > 1) {
        const undo = next(2) === 0;
        log.push(`delete ${one.id}${undo ? " and undo" : ""}`);
        await panelMenu(page, one.id, /^Delete “/);
        await expect(card(page, one.id)).toHaveCount(0);
        if (undo) {
          await undoButton(page).click();
          await expect(card(page, one.id)).toHaveCount(1);
          await settle(page);
          expect
            .soft(await shownPanels(page), `Undo of a deletion: ${log.join("; ")}`)
            .toEqual(panels);
        }
      } else if (what === 7) {
        titles += 1;
        const title = `Title ${titles}`;
        log.push(`title of ${one.id}`);
        await panelMenu(page, one.id, /^Edit “/);
        const editor = page.getByRole("region", { name: t("dashboards.editor.title") });
        await editor
          .getByRole("textbox", { name: t("dashboards.editor.panelTitle") })
          .fill(title);
        await editor
          .getByRole("button", { name: t("dashboards.editor.apply"), exact: true })
          .click();
        await expect(card(page, one.id).getByRole("heading", { level: 2 })).toHaveText(title);
      } else if (what === 8) {
        log.push("reload");
        await settle(page);
        const before = await shownPanels(page);
        await page.reload();
        await expect(card(page, before[0]?.id ?? "")).toBeVisible();
        const edit = page.getByRole("button", { name: t("dashboards.edit"), exact: true }).first();
        await expect(saveButton(page).or(edit).first()).toBeVisible();
        await expect
          .poll(() => shownPanels(page), `a reload keeps the draft: ${log.join("; ")}`)
          .toEqual(before);
        if (await edit.isVisible()) await edit.click();
        await expect(saveButton(page)).toBeVisible();
      } else if (what === 9) {
        log.push("discard");
        await page
          .getByRole("button", { name: t("dashboards.doneEditing"), exact: true })
          .click();
        const ask = page.getByRole("dialog", { name: t("dashboards.finish.title") });
        const edit = page.getByRole("button", { name: t("dashboards.edit"), exact: true }).first();
        await expect(ask.or(edit).first()).toBeVisible();
        if (await ask.isVisible()) {
          await ask
            .getByRole("button", { name: t("dashboards.discard.confirm"), exact: true })
            .click();
        }
        await expect(edit).toBeVisible();
        await agree("discarded");
        await edit.click();
        await expect(saveButton(page)).toBeVisible();
      }
    }
    log.push("last save");
    await saveNow();
    await page.goto(`/dashboards/${id}`);
    await expect(card(page, (await stored(id)).model.panels[0]?.id ?? "p1")).toBeVisible();
    await agree("opened again");
  });
}

const COUNTED =
  "SELECT region, COUNT(*) AS n FROM sales WHERE region = $region AND $__timeFilter(ts) GROUP BY region";

const countedModel = (title: string, sourceId: string) =>
  plainModel(title, {
    variables: [
      {
        name: "region",
        label: "Region",
        type: "custom",
        options: ["Nord", "Ost", "West"],
        current: "Nord",
      },
    ],
    panels: [
      {
        id: "p1",
        type: "table",
        title: "First",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: sourceId, query: { sql: COUNTED } }],
      },
    ],
  });

test("DASH-31 answers in the wrong order after two variable changes leave the last one", async ({
  page,
  world,
}) => {
  const id = await create(countedModel(unique("Falsche Reihenfolge"), world.sourceId));
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const panel = card(page, "p1");
  await expect(panel.getByRole("cell", { name: "Nord", exact: true })).toBeVisible();
  await page.route(/\/panels\/p1\/query/, async (route) => {
    if ((route.request().postData() ?? "").includes("Ost")) await later(3_000);
    await route.fallback().catch(() => undefined);
  });
  const region = page
    .getByRole("region", { name: t("dashboards.variables.label") })
    .getByRole("combobox", { name: "Region" });
  await selectOption(region, "Ost");
  await selectOption(region, "West");
  await expect(panel.getByRole("cell", { name: "West", exact: true })).toBeVisible();
  await later(4_000);
  await expect(panel.getByRole("cell", { name: "West", exact: true })).toBeVisible();
  await expect(panel.getByRole("cell", { name: "Ost", exact: true })).toHaveCount(0);
});

test("DASH-32 answers in the wrong order after two time ranges leave the last one", async ({
  page,
  world,
}) => {
  const id = await create(countedModel(unique("Falsche Zeit"), world.sourceId));
  await signInOwner(page);
  await page.goto(`/dashboards/${id}?from=now-1h&to=now`);
  const panel = card(page, "p1");
  await expect(panel.getByRole("cell", { name: "Nord", exact: true })).toBeVisible();
  const count = () => panel.getByRole("cell").nth(1).textContent();
  const hour = await count();
  let slow = 0;
  await page.route(/\/panels\/p1\/query/, async (route) => {
    slow += 1;
    if (slow === 1) await later(3_000);
    await route.fallback().catch(() => undefined);
  });
  const pick = async (from: string, to: string) => {
    await page.getByRole("button", { name: `Time range: ${t(from)}` }).click();
    await page
      .getByRole("button", { name: new RegExp(`^${t(to)}`) })
      .first()
      .click();
  };
  await pick("dashboards.time.last1h", "dashboards.time.last24h");
  await pick("dashboards.time.last24h", "dashboards.time.last6h");
  await later(5_000);
  const last = await count();
  expect(last, "another range, another count").not.toBe(hour);
  await page.unrouteAll({ behavior: "wait" });
  await page.reload();
  await expect(panel.getByRole("cell", { name: "Nord", exact: true })).toBeVisible();
  expect(last, "the panel shows the range picked last").toBe(await count());
});

test("DASH-33 an older version restored is the one shown and stored", async ({ page }) => {
  const id = await plain("Alte Fassung");
  await signInOwner(page);
  await openEditing(page, id);
  await widen(page, "p1");
  await save(page);
  await expect.poll(async () => (await stored(id)).version).toBe(2);
  await page.goto(`/dashboards/${id}/versions`);
  await page
    .getByRole("button", { name: t("dashboards.history.restoreNamed", { version: 1 }) })
    .click();
  await page
    .getByRole("dialog", { name: t("dashboards.history.restoreTitle") })
    .getByRole("button", { name: t("dashboards.history.restoreConfirm"), exact: true })
    .click();
  await expect.poll(async () => (await stored(id)).version).toBe(3);
  await page.goto(`/dashboards/${id}`);
  await expect(card(page, "p1")).toBeVisible();
  expect(await shownPanels(page)).toEqual(storedPanels((await stored(id)).model));
});

test("DASH-34 a dashboard goes to the trash and comes back whole", async ({
  page,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const title = unique("Papierkorb");
  const id = await create(plainModel(title));
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await page.getByRole("button", { name: t("toolbar.more"), exact: true }).click();
  await page.getByRole("menuitem", { name: t("dashboards.delete"), exact: true }).click();
  await page
    .getByRole("dialog", { name: t("dashboards.delete.title") })
    .getByRole("button", { name: t("dashboards.delete.confirm"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/dashboards\/trash/);
  await page.getByRole("button", { name: t("dashboards.trash.restoreNamed", { title }) }).click();
  await expect(
    page.getByRole("button", { name: t("dashboards.trash.restoreNamed", { title }) }),
  ).toHaveCount(0);
  await page.goto(`/dashboards?q=${encodeURIComponent(title)}`);
  await page.getByRole("link", { name: title }).first().click();
  await expect(card(page, "p1")).toBeVisible();
  expect(await shownPanels(page)).toEqual(storedPanels((await stored(id)).model));
});
