import type { Page } from "@playwright/test";
import { OWNER } from "./support/api";
import { fixGuardClock } from "./support/guard-clock";
import { type Language, t } from "./support/i18n";
import { readRouteSeed } from "./support/routeSeed";
import { expect, signInByRequest, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * Small faults of the layout the last whole UI run before 0.8.9 found: a trail that wraps began
 * its second line with the separator, "Save" in Explore looked like half of a control whose menu
 * is not there, the example in the assistant's empty field was cut on a phone, the card that
 * deletes an organization touched the one above it, and a link in a sentence stood indented when
 * it wrapped to a line of its own. In every browser: they size a field by its text differently.
 */

test.use({ reducedMotion: "reduce", guardServer: true });
test.beforeEach(async ({ context, consoleGuard }) => {
  // WebKit says this of every document whose way there was held up by the test (page.route).
  consoleGuard.allow(/^warning: This document is not cross-origin isolated/);
  await fixGuardClock(context);
});

async function open(
  page: Page,
  name: string,
  width: number,
  language: Language = "en",
): Promise<void> {
  const one = SWEEP_PAGES.find((each) => each.name === name);
  if (one === undefined) throw new Error(`no sweep page ${name}`);
  const { world, extras } = readRouteSeed();
  await page.setViewportSize({ width, height: 900 });
  // The owner's stored language is English.
  await page.route(/\/api\/me\/preferences$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    return route.fulfill({ json: { ...((await answer.json()) as object), language } });
  });
  await signInByRequest(page, OWNER.email, OWNER.password);
  await one.prepare?.(page, world);
  await page.goto(one.path(world, extras));
  await one.ready(page, world, language);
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
  // On a phone Save is an entry of the page's menu.
  await open(page, "explore result", 1280);
  const save = page.getByRole("button", { name: t("analyses.explore.save"), exact: true });
  await expect(save).toBeVisible();
  await expect(page.getByRole("button", { name: t("analyses.explore.more") })).toHaveCount(0);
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

for (const language of ["en", "de"] as const satisfies readonly Language[]) {
  test.describe(`a phone in ${language}`, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-GB" });

    test("the example in the assistant's empty field shows whole", async ({ page }) => {
      await open(page, "ask", 360, language);
      const field = page.locator(".ask-composer__input");
      await expect(field).toHaveValue("");
      // Browsers differ in whether an example counts as the field's content, so the same text is
      // laid out beside it, in the field's width and font.
      const cut = await field.evaluate((one) => {
        const { font, lineHeight, letterSpacing } = getComputedStyle(one);
        const text = document.createElement("div");
        Object.assign(text.style, {
          position: "absolute",
          width: `${one.clientWidth}px`,
          font,
          lineHeight,
          letterSpacing,
          whiteSpace: "pre-wrap",
        });
        text.textContent = (one as HTMLTextAreaElement).placeholder;
        document.body.append(text);
        const height = text.getBoundingClientRect().height;
        text.remove();
        return height - one.clientHeight;
      });
      expect(cut).toBeLessThanOrEqual(1);
    });

    test("a link that wraps starts where the sentence starts", async ({ page }) => {
      await open(page, "report", 360, language);
      const link = page.locator(".report-banner .link-button");
      await expect(link).toBeVisible();
      // On a line of its own, whatever the length of the sentence before it.
      const [text, sentence] = await link.evaluate((one) => {
        one.before(document.createElement("br"));
        const range = document.createRange();
        range.selectNodeContents(one);
        const box = (one.parentElement as HTMLElement).getBoundingClientRect();
        return [range.getClientRects()[0]?.left ?? 0, box.left];
      });
      expect(Math.abs((text ?? 0) - (sentence ?? 0))).toBeLessThanOrEqual(1);
    });
  });
}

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
