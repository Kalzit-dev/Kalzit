import { unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import {
  card,
  create,
  later,
  openEditing,
  panelMenu,
  plain,
  plainModel,
  save,
  saveButton,
  saveDialog,
  shownPanels,
  stored,
  storedPanels,
  textPanel,
  withOwner,
} from "./dash-kit";

test.use({ viewport: { width: 1600, height: 1000 } });

test("DASH-6c a folder chosen in the settings can still be saved after Cancel", async ({
  page,
}) => {
  const id = await plain("Ordner nach Abbrechen");
  const name = unique("Ordner");
  const folder = await withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/folders`, {
      data: { name, parentId: null },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  });
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/settings`);
  const field = page.getByRole("combobox", { name: t("dashboards.column.folder") });
  const submit = page.getByRole("button", {
    name: t("dashboards.settingsPage.save"),
    exact: true,
  });
  await selectOption(field, name);
  await expect(field).toHaveAttribute("value", folder);
  await expect(submit).toBeEnabled();
  await submit.click();
  await saveDialog(page)
    .getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true })
    .click();
  await expect(saveDialog(page)).toHaveCount(0);
  const seen: string[] = [];
  for (const wait of [0, 500, 1_500, 3_000]) {
    await later(wait);
    seen.push(`${(await field.getAttribute("value")) === folder ? "chosen" : "not chosen"} / Save ${await submit.isEnabled()}`);
  }
  expect(seen.at(-1), `folder and Save after Cancel: ${seen.join(" | ")}`).toBe("chosen / Save true");
});

test("DASH-7c new fixed values reach the bar and the panels while editing", async ({ page }) => {
  const id = await plain("Werte beim Bearbeiten", {
    variables: [
      { name: "stage", label: "Stage", type: "custom", options: ["alpha", "beta"], current: "alpha" },
    ],
  });
  await signInOwner(page);
  await openEditing(page, id);
  await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
  await page.getByRole("link", { name: t("dashboards.settingsPage.section.variables") }).click();
  await page
    .locator("section.variable-editor")
    .first()
    .getByRole("textbox", { name: t("dashboards.variables.values") })
    .fill("gamma, delta");
  await page.getByRole("button", { name: t("dashboards.editor.apply"), exact: true }).click();
  await expect(card(page, "p1")).toBeVisible();
  await later(1_000);
  const box = page
    .getByRole("region", { name: t("dashboards.variables.label") })
    .getByRole("combobox", { name: "Stage" });
  expect(await box.getAttribute("value"), "the bar shows a value the variable still has").toMatch(
    /gamma|delta/,
  );
});

test("DASH-37 an exported model imports as it was", async ({ page }) => {
  const title = unique("Rundreise");
  await signInOwner(page);
  await page.goto("/dashboards?create=import");
  const dialog = page.getByRole("dialog", { name: t("dashboardTools.import.title") });
  const model = plainModel(title);
  await dialog
    .getByLabel(t("dashboardTools.import.text"))
    .fill(JSON.stringify({ kalzit: "dashboard", exportVersion: 1, model, datasources: [] }));
  await dialog.getByRole("button", { name: t("dashboardTools.import.check"), exact: true }).click();
  await dialog
    .getByRole("button", { name: t("dashboardTools.import.confirm"), exact: true })
    .click();
  await expect(card(page, "p1")).toBeVisible();
  const made = /dashboards\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const answer = (await stored(made)).model;
  expect(await shownPanels(page)).toEqual(storedPanels(answer));
  expect(answer.panels.map((p) => p.grid)).toEqual(model.panels.map((p) => p.grid));
});

function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return Math.floor((((n ^ (n >>> 14)) >>> 0) / 4_294_967_296) * below);
  };
}

for (const seed of [5, 17, 29, 43]) {
  test(`DASH-38 seed ${seed}: rows and a variable are saved as the page showed them`, async ({
    page,
  }) => {
    const id = await create({
      ...plainModel(unique(`Zeilen ${seed}`)),
      variables: [{ name: "stage", label: "Stage", type: "custom", options: ["a", "b"], current: "a" }],
      rows: [
        { id: "r1", title: "Row one" },
        { id: "r2", title: "Row two" },
      ],
      panels: [
        textPanel("p1", "One", { x: 0, y: 0, w: 8, h: 6 }),
        { ...textPanel("p2", "Two", { x: 0, y: 0, w: 8, h: 6 }), rowId: "r1" },
        { ...textPanel("p3", "Three", { x: 8, y: 0, w: 8, h: 6 }), rowId: "r1" },
        { ...textPanel("p4", "Four", { x: 0, y: 0, w: 12, h: 6 }), rowId: "r2" },
      ],
    });
    await signInOwner(page);
    await openEditing(page, id);
    const next = random(seed);
    const log: string[] = [];
    let label = "Stage";
    const check = async () => {
      if (await saveButton(page).isDisabled()) return;
      const before = await shownPanels(page);
      await save(page);
      await expect(saveButton(page)).toBeDisabled();
      const model = (await stored(id)).model;
      const plainOf = (list: { id: string; title: string; grid: { w: number; h: number } }[]) =>
        list.map((p) => [p.id, p.title, p.grid.w, p.grid.h]);
      expect(plainOf(storedPanels(model)), log.join("; ")).toEqual(plainOf(before));
      expect(model.variables[0]?.label, log.join("; ")).toBe(label);
      await page.reload();
      await expect(card(page, before[0]?.id ?? "")).toBeVisible();
      expect(await shownPanels(page), `opened again after: ${log.join("; ")}`).toEqual(before);
      const edit = page.getByRole("button", { name: t("dashboards.edit"), exact: true }).first();
      await expect(saveButton(page).or(edit).first()).toBeVisible();
      if (await edit.isVisible()) await edit.click();
      await expect(saveButton(page)).toBeVisible();
    };
    for (let step = 0; step < 16; step += 1) {
      const panels = await shownPanels(page);
      const one = panels[next(panels.length)];
      const what = next(8);
      if (one === undefined || what === 0) {
        log.push("save");
        await check();
      } else if (what <= 4) {
        const key = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"][next(4)] ?? "ArrowUp";
        const keys = what <= 2 ? key : `Shift+${key}`;
        const times = 1 + next(5);
        log.push(`${keys} x${times} on ${one.id}`);
        await card(page, one.id).locator(".panel-card__handle").focus();
        for (let n = 0; n < times; n += 1) await page.keyboard.press(keys);
      } else if (what === 5 && panels.length < 9) {
        log.push(`duplicate ${one.id}`);
        await panelMenu(page, one.id, /^Duplicate “/);
        await expect.poll(async () => (await shownPanels(page)).length).toBe(panels.length + 1);
      } else if (what === 6 && panels.length > 2) {
        log.push(`delete ${one.id}`);
        await panelMenu(page, one.id, /^Delete “/);
        await expect(card(page, one.id)).toHaveCount(0);
      } else {
        label = `Stage ${step}`;
        log.push(`label ${label}`);
        await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
        await page
          .getByRole("link", { name: t("dashboards.settingsPage.section.variables") })
          .click();
        await page
          .locator("section.variable-editor")
          .first()
          .getByRole("textbox", { name: t("dashboards.variables.labelField") })
          .first()
          .fill(label);
        await page.getByRole("button", { name: t("dashboards.editor.apply"), exact: true }).click();
        await expect(page.getByRole("combobox", { name: label, exact: true })).toBeVisible();
      }
    }
    log.push("last save");
    await check();
  });
}
