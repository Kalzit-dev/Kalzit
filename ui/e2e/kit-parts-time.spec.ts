import type { Locator, Page } from "@playwright/test";
import { Api, type Member, unique } from "./support/api";
import { t } from "./support/i18n";
import { findOverflow } from "./support/overflow";
import { expect, signInByRequest, test } from "./support/test";

/**
 * Parts of the kit that every page uses, where only a browser shows whether they work: the focus
 * and the times in the time range picker, a long select that is typed on, notifications above the
 * bar to save, a tag longer than its place, a popover beside the page's scroll bar.
 */

const QUERY = "SELECT 'Nord' AS region, 5 AS amount UNION ALL SELECT 'West', 7";

let owner: Api;
const made = { rules: [] as string[], dashboards: [] as string[] };
const org = (path: string) => `/api/orgs/${owner.orgId}${path}`;

test.use({ timezoneId: "Europe/Berlin" });

test.beforeAll(async ({ world }) => {
  owner = await Api.owner();
  const allowed = await owner.context.put(org(`/datasources/${world.sourceId}/alerting`), {
    data: { enabled: true },
  });
  expect(allowed.ok(), await allowed.text()).toBe(true);
});

test.afterAll(async () => {
  for (const id of made.rules) {
    await owner.context.delete(org(`/alerting/rules/${id}`));
  }
  for (const id of made.dashboards) {
    await owner.trashDashboard(id);
  }
  await owner.dispose();
});

/** An account of its own, so its preferences disturb no other test. */
async function signInPerson(page: Page, role: string): Promise<Member> {
  const member = await owner.createMember(unique("Kit"), role);
  await signInByRequest(page, member.email, member.password);
  return member;
}

async function dashboard(panels: unknown[] = []): Promise<string> {
  const id = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Kit"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels,
  });
  made.dashboards.push(id);
  return id;
}

async function rule(sourceId: string, name: string): Promise<string> {
  const answer = await owner.context.post(org("/alerting/rules"), {
    data: {
      name,
      datasourceId: sourceId,
      query: { query: { sql: QUERY }, steps: [], variables: {} },
      reduce: { shape: "frame", function: "max" },
      condition: { op: "gt", value: 1 },
      intervalSecs: 60,
    },
  });
  expect(answer.ok(), await answer.text()).toBe(true);
  const { id } = (await answer.json()) as { id: string };
  made.rules.push(id);
  return id;
}

const from = (page: Page) => page.getByLabel(t("dashboards.time.from"), { exact: true });
const to = (page: Page) => page.getByLabel(t("dashboards.time.to"), { exact: true });
const firstDay = (page: Page) =>
  page.getByRole("dialog").getByRole("grid").locator('button[tabindex="0"]');

async function openPicker(page: Page) {
  await page
    .getByRole("button", { name: /^Time range: / })
    .first()
    .click();
  await expect(from(page)).toBeVisible();
}

test("the picker shows the times that were entered when it opens again", async ({ page }) => {
  await signInPerson(page, "editor");
  const zone = await page.request.patch("/api/me/preferences", {
    data: { timeZone: "Europe/Berlin" },
  });
  expect(zone.ok(), await zone.text()).toBe(true);
  await page.goto(`/dashboards/${await dashboard()}`);
  await openPicker(page);
  await from(page).fill("2026-12-10 08:00");
  await to(page).fill("2026-12-10 18:00:99");
  const apply = page.getByRole("button", { name: t("dashboards.time.apply") });
  await apply.click();
  await expect(page.getByText(t("dashboards.time.error.invalidTo"))).toBeVisible();
  await to(page).fill("2026-12-10 18:00");
  await apply.click();
  await expect(page).toHaveURL(/from=2026-12-10T07/);
  await openPicker(page);
  await expect(from(page)).toHaveValue("2026-12-10 08:00");
  await expect(to(page)).toHaveValue("2026-12-10 18:00");
});

test("picking days with the keyboard keeps the focus; a typed day turns the month", async ({
  page,
}) => {
  await signInPerson(page, "editor");
  await page.goto(`/dashboards/${await dashboard()}`);
  await openPicker(page);
  const pickEnd = page.getByRole("button", { name: t("toolbar.calendar.pickEnd") });
  await page.getByRole("button", { name: t("toolbar.calendar.pickStart") }).focus();
  await page.keyboard.press("Enter");
  await firstDay(page).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(pickEnd).toHaveAttribute("aria-pressed", "true");
  await expect(firstDay(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("grid")).toHaveCount(0);
  await expect(pickEnd).toBeFocused();

  await page.getByRole("button", { name: t("toolbar.calendar.pickStart") }).click();
  await from(page).fill("2026-03-15 00:00");
  await expect(page.getByRole("grid", { name: /March 2026/ })).toBeVisible();
  await expect(from(page)).toBeFocused();
});

test("the audit log's date field turns its calendar to the typed day", async ({ page }) => {
  await signInPerson(page, "admin");
  await page.goto("/admin/org/audit");
  await page.getByRole("button", { name: new RegExp(`^${t("admin.audit.period")}`) }).click();
  await page.getByRole("radio", { name: t("admin.audit.ownPeriod"), exact: true }).click();
  await page.getByRole("button", { name: t("serverAdmin.audit.pickFrom") }).click();
  await expect(page.getByRole("grid")).toBeVisible();
  await page.getByLabel(t("admin.audit.from"), { exact: true }).fill("2026-03-15");
  await expect(page.getByRole("grid", { name: /March 2026/ })).toBeVisible();
});

test("typing on a closed long select searches for the whole word", async ({ page }) => {
  await signInPerson(page, "editor");
  await page.goto("/account");
  const zone = page.getByLabel(t("shell.preferences.timeZone")).first();
  await zone.focus();
  await page.keyboard.type("Lisbon");
  await expect(page.getByRole("combobox", { name: t("common.select.search") })).toHaveValue(
    "Lisbon",
  );
  await expect(page.getByRole("option")).toHaveCount(1);
});

/** What the notification covers of the box, in pixels of height; the two are measured at once. */
const covered = async (toast: Locator, box: Locator) =>
  toast.evaluate(
    (element, other) => {
      const a = element.getBoundingClientRect();
      const b = (other as Element).getBoundingClientRect();
      const wide = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      return wide <= 0 ? 0 : Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    },
    await box.elementHandle(),
  );

for (const width of [1280, 820, 390]) {
  test(`a rule is saved twice in a row with the pointer at ${width} px`, async ({
    page,
    world,
  }) => {
    const id = await rule(world.sourceId, unique("Kit Regel"));
    await page.setViewportSize({ width, height: 800 });
    await signInPerson(page, "admin");
    await page.goto(`/alerting/rules/${id}`);
    await page.getByRole("link", { name: t("alerting.overview.edit"), exact: true }).click();
    const threshold = page.getByLabel(t("alerting.editor.threshold"), { exact: true });
    await threshold.fill("250");
    const bar = page.getByRole("region", { name: t("common.saveBar.label"), exact: true });
    const save = bar.getByRole("button", { name: t("common.saveBar.save"), exact: true });
    const middle = async () => {
      const box = await save.boundingBox();
      expect(box).not.toBeNull();
      return [
        (box?.x ?? 0) + (box?.width ?? 0) / 2,
        (box?.y ?? 0) + (box?.height ?? 0) / 2,
      ] as const;
    };
    // On a phone the bar stays for its own action and says that nothing is open.
    const saved = async () => {
      if (width < 768) {
        await expect(bar).toContainText(t("common.saveBar.none"));
      } else {
        await expect(bar).toHaveCount(0);
      }
    };
    await expect(save).toBeVisible();
    await page.mouse.click(...(await middle()));
    const toast = page.locator(".toaster .toast").first();
    await expect(toast).toBeVisible();
    await saved();
    // The pointer rests where Save was pressed, on the notification or not; the next change is typed.
    await threshold.fill("260");
    await expect(save).toBeVisible();
    expect(await toast.count(), "the notification is still there").toBe(1);
    expect(await covered(toast, bar)).toBe(0);
    // A bare click where the button is: it does not wait for the notification to go.
    await page.mouse.click(...(await middle()));
    await saved();
    const stored = await owner.context.get(org(`/alerting/rules/${id}`));
    expect(((await stored.json()) as { condition: { value: number } }).condition.value).toBe(260);
    if (width < 768) {
      // On a phone the rule's page has its actions at the lower edge: they stay free too.
      await page.goBack();
      const actions = page.getByRole("region", { name: t("alerting.overview.actions") });
      await expect(actions).toBeVisible();
      await expect(toast).toBeVisible();
      expect(await covered(toast, actions)).toBe(0);
    }
  });
}

test("a label longer than a phone ends in an ellipsis and keeps its whole text", async ({
  page,
  world,
}) => {
  const name = unique("Umsatz der Region Nord faellt unter den Durchschnitt der letzten Wochen");
  const id = await rule(world.sourceId, name);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInPerson(page, "admin");
  await page.goto(`/alerting/policies?check=${id}`);
  const label = page.locator(".policy-check__result").getByText(`alertname=${name}`);
  await expect(label).toBeVisible();
  const { scrollWidth, width, offenders } = await findOverflow(page);
  expect(offenders).toEqual([]);
  expect(scrollWidth).toBeLessThanOrEqual(width);
  await expect(label).toHaveAttribute("title", `alertname=${name}`);
});

test("a popover near the right edge ends before the page's scroll bar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInPerson(page, "admin");
  await page.goto("/admin/org/audit");
  const button = page.getByRole("button", { name: new RegExp(`^${t("admin.audit.period")}`) });
  await expect(button).toBeVisible();
  // At the very end of the page's room, whatever stands before it in this toolbar.
  await button.evaluate((element) => {
    const main = element.closest(".shell__main") as HTMLElement;
    const end = main.getBoundingClientRect().left + main.clientLeft + main.clientWidth;
    element.style.translate = `${end - 8 - element.getBoundingClientRect().right}px 0`;
  });
  await button.click();
  const popover = page.getByRole("dialog", { name: t("admin.audit.period") });
  await expect(popover).toBeVisible();
  const over = await popover.evaluate((element) => {
    const main = document.querySelector(".shell__main") as HTMLElement;
    const end = main.getBoundingClientRect().left + main.clientLeft + main.clientWidth;
    return element.getBoundingClientRect().right - end;
  });
  expect(over).toBeLessThanOrEqual(0);
});

test("a numbered list with blank lines between its points counts on", async ({ page }) => {
  const id = await dashboard([
    {
      id: "p",
      type: "text",
      title: "Steps",
      grid: { x: 0, y: 0, w: 12, h: 8 },
      targets: [],
      transformations: [],
      options: { mode: "markdown", content: "1. one\n\n2. two\n\n3. three" },
      fieldConfig: {},
    },
  ]);
  await signInPerson(page, "viewer");
  await page.goto(`/dashboards/${id}`);
  const text = page.locator(".text-panel");
  await expect(text.locator("li")).toHaveCount(3);
  await expect(text.locator("ol")).toHaveCount(1);
});

test("a link that could not be copied is said, as over plain HTTP", async ({ page, glitches }) => {
  glitches.allow("error-toast", /\/handbook\//, "the test takes the clipboard away");
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", { get: () => undefined });
  });
  await signInPerson(page, "viewer");
  await page.goto("/handbook/backup");
  // The link shows while the pointer is over its heading.
  const heading = page.locator(".hb-heading").first();
  await heading.hover();
  await heading.getByRole("link", { name: t("handbook.anchor") }).click();
  await expect(page.getByText(t("handbook.anchorFailed"))).toBeVisible();
});
