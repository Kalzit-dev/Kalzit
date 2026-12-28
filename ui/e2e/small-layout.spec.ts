import type { Page } from "@playwright/test";
import { OWNER } from "./support/api";
import { fixGuardClock } from "./support/guard-clock";
import { t } from "./support/i18n";
import { readRouteSeed } from "./support/routeSeed";
import { expect, signIn, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * Small faults of the layout the last whole UI run before 0.8.9 found: a trail that wraps began
 * its second line with the separator, "Save" in Explore looked like half of a control whose menu
 * is not there, the example in the assistant's empty field was cut on a phone, and the card that
 * deletes an organization touched the one above it.
 */

test.use({ reducedMotion: "reduce", guardServer: true });
test.beforeEach(async ({ context }) => {
  await fixGuardClock(context);
});

async function open(page: Page, name: string, width: number): Promise<void> {
  const one = SWEEP_PAGES.find((each) => each.name === name);
  if (one === undefined) throw new Error(`no sweep page ${name}`);
  const { world, extras } = readRouteSeed();
  await page.setViewportSize({ width, height: 900 });
  await signIn(page, OWNER.email, OWNER.password, "en");
  await one.prepare?.(page, world);
  await page.goto(one.path(world, extras));
  await one.ready(page, world, "en");
}

test("a trail that wraps starts no line with its separator", async ({ page }) => {
  await open(page, "team", 1024);
  const trail = page.locator(".breadcrumbs__list");
  // Narrow enough to wrap, whatever the team is called.
  await trail.evaluate((list) => {
    (list as HTMLElement).style.width = "12rem";
  });
  const items = await trail.locator(".breadcrumbs__item").evaluateAll((all) =>
    all.map((item) => ({
      top: Math.round(item.getBoundingClientRect().top),
      before: getComputedStyle(item, "::before").content,
      after: getComputedStyle(item, "::after").content,
    })),
  );
  expect(new Set(items.map((item) => item.top)).size).toBeGreaterThan(1);
  expect(items.map((item) => item.before)).toEqual(items.map(() => "none"));
  expect(items.map((item) => item.after)).toEqual([...items.slice(1).map(() => '"/"'), "none"]);
});

test("Save in Explore has four round corners while it has no menu", async ({ page }) => {
  await open(page, "explore result", 360);
  const save = page.getByRole("button", { name: t("analyses.explore.save"), exact: true });
  await expect(save).toBeVisible();
  await expect(page.locator(".explore-save__more")).toHaveCount(0);
  const corners = await save.evaluate((button) => {
    const style = getComputedStyle(button);
    return [
      style.borderStartStartRadius,
      style.borderStartEndRadius,
      style.borderEndStartRadius,
      style.borderEndEndRadius,
    ];
  });
  expect(new Set(corners).size, corners.join(", ")).toBe(1);
  expect(corners[0]).not.toBe("0px");
});

test("the example in the assistant's empty field shows whole on a phone", async ({ page }) => {
  await open(page, "ask", 360);
  const field = page.locator(".ask-composer__input");
  await expect(field).toHaveValue("");
  const cut = await field.evaluate((one) => one.scrollHeight - one.clientHeight);
  expect(cut).toBeLessThanOrEqual(1);
});

test("the cards of an organization's settings stand apart", async ({ page }) => {
  await open(page, "home", 1280);
  const me = (await (await page.request.get("/api/me")).json()) as { orgs: { id: string }[] };
  await page.goto(`/admin/server/organizations/${me.orgs[0]?.id}?tab=settings`);
  const first = page.getByRole("list", { name: t("admin.orgPage.tab.settings"), exact: true });
  const second = page.getByRole("list", { name: t("admin.orgs.delete.cardTitle"), exact: true });
  await expect(second).toBeVisible();
  const [above, below] = [await first.boundingBox(), await second.boundingBox()];
  expect((below?.y ?? 0) - ((above?.y ?? 0) + (above?.height ?? 0))).toBeGreaterThanOrEqual(8);
});
