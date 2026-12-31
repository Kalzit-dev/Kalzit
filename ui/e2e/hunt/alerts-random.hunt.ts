import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import {
  alerting,
  bar,
  body,
  clearToasts,
  nameField,
  openRule,
  policies,
  policy,
  quiet,
  random,
  readRule,
  rule,
  ruleInput,
  saveButton,
  source,
  threshold,
} from "./alerts-kit";

test.use({ sentinels: false });

let owner: Api;
let first: string;
let second: string;
test.beforeAll(async () => {
  owner = await Api.owner();
  first = await source(owner);
  second = await source(owner);
});
test.afterAll(async () => {
  await owner.dispose();
});
test.beforeEach(({ consoleGuard }) => quiet(consoleGuard));

for (const seed of [21, 22, 23]) {
  test(`RANDOM rule editor, seed ${seed}: the page and the server agree`, async ({ page }) => {
    test.setTimeout(400_000);
    const next = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    const made = await rule(owner, first);
    await signInOwner(page);
    page.on("dialog", (dialog) => void dialog.accept());
    await openRule(page, made.id);
    const description = page.getByLabel(t("alerting.editor.description"), { exact: true });
    const field = (key: string) => page.getByLabel(t(`alerting.editor.${key}`), { exact: true });
    const log: string[] = [];
    let saved = {
      name: made.name,
      description: "",
      value: 1,
      intervalSecs: 60,
      forSecs: 0,
      labels: {} as Record<string, string>,
      paused: false,
    };
    let want = structuredClone(saved);
    let rows: { key: string; value: string }[] = [];
    let savedRows: { key: string; value: string }[] = [];
    for (let step = 0; step < 45; step += 1) {
      const action = pick([
        "name",
        "description",
        "value",
        "interval",
        "for",
        "label",
        "unlabel",
        "pause",
        "preview",
        "save",
        "save",
        "discard",
        "away",
        "reload",
      ]);
      log.push(action);
      await clearToasts(page);
      const about = `seed ${seed}: ${log.join(" ")}`;
      if (action === "name") {
        want.name = `${made.name} ${step}`;
        await nameField(page).fill(want.name);
      } else if (action === "description") {
        want.description = `Text ${step}`;
        await description.fill(want.description);
      } else if (action === "value") {
        want.value = pick([0, -3, 2.5, 100, 99999]);
        await threshold(page).fill(String(want.value));
      } else if (action === "interval") {
        const secs = pick([60, 300]);
        want.intervalSecs = secs;
        await selectOption(field("interval"), { value: String(secs) });
        // The time before a notification follows the interval; the page says what it became.
        want.forSecs = Number(await field("notifyAfter").getAttribute("value"));
        expect(want.forSecs % secs, `${about}: a multiple of the interval`).toBe(0);
      } else if (action === "for") {
        const secs = pick([0, 300]);
        want.forSecs = secs;
        await selectOption(field("notifyAfter"), { value: String(secs) });
      } else if (action === "label" && rows.length < 5) {
        const row = { key: `k${step}`, value: `w${step}` };
        await page.getByRole("button", { name: t("alerting.editor.addLabel"), exact: true }).click();
        const index = rows.length + 1;
        await page.getByLabel(t("alerting.editor.labelKeyNamed", { index })).fill(row.key);
        await page.getByLabel(t("alerting.editor.labelValueNamed", { index })).fill(row.value);
        rows = [...rows, row];
      } else if (action === "unlabel" && rows.length > 0) {
        const row = pick(rows);
        await page
          .getByRole("button", {
            name: t("alerting.editor.removeLabel", { name: row.key }),
            exact: true,
          })
          .click();
        rows = rows.filter((each) => each !== row);
      } else if (action === "pause") {
        want.paused = !want.paused;
        saved.paused = want.paused;
        await page.getByRole("switch", { name: t("alerting.editor.active") }).click();
        await expect
          .poll(async () => (await readRule(owner, made.id)).paused, { message: about })
          .toBe(want.paused);
      } else if (action === "preview") {
        await page.getByRole("button", { name: t("alerting.preview.run") }).click();
        await expect(page.getByText(/^Evaluated at/), about).toBeVisible();
      } else if (action === "discard" && (await bar(page).count()) > 0) {
        await bar(page).getByRole("button", { name: t("common.saveBar.discard") }).click();
        want = structuredClone(saved);
        rows = [...savedRows];
      } else if (action === "reload") {
        await page.reload();
        await expect(threshold(page), about).toBeVisible();
        want = structuredClone(saved);
        rows = [...savedRows];
      } else if (action === "away") {
        // To the overview and back with the browser, giving up what is not saved.
        const dirty = (await bar(page).count()) > 0;
        await page
          .getByRole("navigation", { name: t("shell.breadcrumbs") })
          .getByRole("link", { name: saved.name, exact: true })
          .click();
        if (dirty) {
          await page
            .getByRole("dialog", { name: t("dashboards.leave.title") })
            .getByRole("button", { name: t("dashboards.leave.confirm") })
            .click();
        }
        await expect(page, about).toHaveURL(new RegExp(`${made.id}$`));
        // A person sees the overview before going back.
        await expect(page.getByRole("link", { name: t("alerting.tab.history") }).last()).toBeVisible();
        await page.waitForTimeout(1_000);
        await page.goBack();
        await expect(threshold(page), about).toBeVisible();
        want = structuredClone(saved);
        rows = [...savedRows];
      } else if (action === "save" && (await bar(page).count()) > 0) {
        await saveButton(page).click();
        await expect(bar(page), about).toHaveCount(0);
        want.labels = Object.fromEntries(rows.map((row) => [row.key, row.value]));
        const stored = await readRule(owner, made.id);
        expect(
          {
            name: stored.name,
            description: stored.description,
            value: stored.condition.value,
            intervalSecs: stored.intervalSecs,
            forSecs: stored.forSecs,
            labels: stored.labels,
            paused: stored.paused,
          },
          about,
        ).toEqual(want);
        saved = structuredClone(want);
        // Stored labels come back in the order of their names.
        savedRows = [...rows].sort((a, b) => (a.key < b.key ? -1 : 1));
        rows = [...savedRows];
      }
      await expect(nameField(page), about).toHaveValue(want.name);
      await expect(description, about).toHaveValue(want.description);
      await expect(threshold(page), about).toHaveValue(String(want.value));
      expect(await field("interval").getAttribute("value"), about).toBe(String(want.intervalSecs));
      expect(await field("notifyAfter").getAttribute("value"), about).toBe(String(want.forSecs));
    }
  });
}

for (const seed of [31, 32]) {
  test(`RANDOM policy editor, seed ${seed}: the page and the server agree`, async ({ page }) => {
    test.setTimeout(300_000);
    const next = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    const made = await policy(owner);
    await signInOwner(page);
    page.on("dialog", (dialog) => void dialog.accept());
    await page.goto(`/alerting/policies/${made.id}`);
    const value = page.getByLabel(t("alerting.policies.matcherValueOf", { index: 1 }));
    await expect(value).toBeVisible();
    const matcher = async () =>
      (
        (await policies(owner)).find((each) => each.id === made.id)?.matchers[0] as {
          value: string;
        }
      ).value;
    const log: string[] = [];
    let saved = { name: made.name, value: await value.inputValue() };
    let want = { ...saved };
    for (let step = 0; step < 35; step += 1) {
      const action = pick(["name", "value", "save", "save", "discard", "reload", "away"]);
      log.push(action);
      await clearToasts(page);
      const about = `seed ${seed}: ${log.join(" ")}`;
      if (action === "name") {
        want.name = `${made.name} ${step}`;
        await nameField(page).fill(want.name);
      } else if (action === "value") {
        want.value = `wert_${step}`;
        await value.fill(want.value);
      } else if (action === "discard" && (await bar(page).count()) > 0) {
        await bar(page).getByRole("button", { name: t("common.saveBar.discard") }).click();
        want = { ...saved };
      } else if (action === "reload") {
        await page.reload();
        await expect(value, about).toBeVisible();
        want = { ...saved };
      } else if (action === "away") {
        const dirty = (await bar(page).count()) > 0;
        await page
          .getByRole("navigation", { name: t("shell.breadcrumbs") })
          .getByRole("link", { name: t("alerting.tab.policies") })
          .click();
        if (dirty) {
          await page
            .getByRole("dialog", { name: t("dashboards.leave.title") })
            .getByRole("button", { name: t("dashboards.leave.confirm") })
            .click();
        }
        await expect(page, about).toHaveURL(/\/policies$/);
        await page.goBack();
        await expect(value, about).toBeVisible();
        want = { ...saved };
      } else if (action === "save" && (await bar(page).count()) > 0) {
        await saveButton(page).click();
        await expect(bar(page), about).toHaveCount(0);
        const stored = (await policies(owner)).find((each) => each.id === made.id);
        expect(stored?.name, about).toBe(want.name);
        expect(await matcher(), about).toBe(want.value);
        saved = { ...want };
      }
      await expect(nameField(page), about).toHaveValue(want.name);
      await expect(value, about).toHaveValue(want.value);
    }
  });
}

test("CHECK a rule from files is read only in its editor and the list", async ({ page }) => {
  const set = unique("jagd").replace(/[^A-Za-z0-9._-]/g, "-");
  const input = ruleInput(first);
  const files = [
    {
      path: "sources/quelle.json",
      content: JSON.stringify({
        apiVersion: "kalzit/v1",
        kind: "AlertRule",
        uid: `${set}-regel`,
        spec: input,
      }),
    },
  ];
  await body(
    await owner.context.post(`/api/orgs/${owner.orgId}/provisioning/apply`, {
      data: { set, prune: false, secretValues: {}, files },
    }),
    "apply",
  );
  const { items } = await body<{ items: { id: string; name: string }[] }>(
    await owner.context.get(alerting(owner, "/rules")),
    "rules",
  );
  const id = items.find((item) => item.name === input.name)?.id ?? "";
  await signInOwner(page);
  await openRule(page, id);
  await expect(page.getByRole("button", { name: t("provisioning.badge.managed") })).toBeVisible();
  await expect(nameField(page)).toHaveAttribute("readonly", "");
  await expect(threshold(page)).toHaveAttribute("readonly", "");
  await expect(bar(page)).toHaveCount(0);
  await page.goto("/alerting");
  await page.getByRole("searchbox", { name: t("alerting.rules.search") }).fill(input.name);
  await page
    .getByRole("button", { name: t("alerting.rules.menu.label", { name: input.name }) })
    .click();
  await expect(page.getByRole("menuitem").first()).toBeVisible();
  const remove = page.getByRole("menuitem", { name: t("alerting.rules.menu.delete") });
  if ((await remove.count()) > 0) await expect(remove).toBeDisabled();
  // Pausing is no part of the file and keeps working (provisioning.outside.alertRule).
  await page.getByRole("menuitem", { name: t("alerting.rules.menu.pause") }).click();
  await expect.poll(async () => (await readRule(owner, id)).paused).toBe(true);
});

test("CHECK a policy is deleted from its page and leaves the tree", async ({ page }) => {
  const made = await policy(owner);
  await signInOwner(page);
  await page.goto(`/alerting/policies/${made.id}`);
  await page.getByRole("button", { name: t("alerting.policies.menu.delete") }).click();
  await page
    .getByRole("dialog", { name: t("alerting.policies.deleteTitle", { name: made.name }) })
    .getByRole("button", { name: /delete/i })
    .last()
    .click();
  await expect(page).toHaveURL(/\/policies$/);
  await expect(page.getByRole("treeitem", { name: made.name, exact: true })).toHaveCount(0);
  expect((await policies(owner)).some((each) => each.id === made.id)).toBe(false);
  expect(second).not.toBe(first);
});
