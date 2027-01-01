import type { Browser, Page } from "@playwright/test";
import { baseUrl } from "./support/api";
import { seriousViolations } from "./support/axe";
import { shareBehindText, systemColor } from "./support/colors";
import { expect, test } from "./support/test";
import {
  GALLERY_PATH,
  type Group,
  giveRoom,
  onlyGroup,
  STEPS,
  sectionOf,
  toTop,
} from "./visual/kitGallery";

/**
 * The kit gallery (ui/src/kitGallery, board KitCss087 frame 13) has no serious accessibility
 * violation: every component of the kit at rest and every state it opens (a popover, a drawer, a
 * dialog, a menu, a toast, the select's list), in both themes and on a phone. The page is part of
 * the e2e build only (KALZIT_KIT_GALLERY=1, scripts/kit-gallery.mjs); a release build has none.
 */

const VARIANTS = [
  { colorScheme: "light", width: 1280, height: 800 },
  { colorScheme: "dark", width: 1280, height: 800 },
  { colorScheme: "light", width: 360, height: 780 },
] as const;

for (const variant of VARIANTS) {
  test.describe(`${variant.colorScheme} theme, ${variant.width} px`, () => {
    async function open(browser: Browser) {
      const context = await browser.newContext({
        baseURL: baseUrl(),
        locale: "en-US",
        colorScheme: variant.colorScheme,
        viewport: { width: variant.width, height: variant.height },
      });
      const page = await context.newPage();
      await page.goto(GALLERY_PATH);
      await expect(page.getByRole("heading", { name: "Kit gallery", level: 1 })).toBeVisible();
      return { context, page };
    }

    test("at rest: no serious accessibility violations", async ({ browser }) => {
      const { context, page } = await open(browser);
      // The kit's texts from the areas' chunks are there, not their keys.
      await expect(page.getByText("Page 1 of 9", { exact: true })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
      await context.close();
    });

    test("a padded card's title starts on its content's edge", async ({ browser }) => {
      const { context, page } = await open(browser);
      const card = page.getByRole("region", { name: "Padded card" });
      const title = await card.getByRole("heading", { name: "Padded card" }).boundingBox();
      const content = await card.getByText("Content of the card.").boundingBox();
      expect(title).not.toBeNull();
      expect(content).not.toBeNull();
      // Not one inset further in than the content (the card's inset and the title line's own).
      expect(Math.abs((title?.x ?? 0) - (content?.x ?? 0))).toBeLessThan(1);
      await context.close();
    });

    for (const step of STEPS.filter((candidate) => candidate.name.includes("open"))) {
      test(`${step.group} ${step.name}: no serious accessibility violations`, async ({
        browser,
      }) => {
        const { context, page } = await open(browser);
        await step.run(page);
        expect(await seriousViolations(page)).toEqual([]);
        await context.close();
      });
    }
  });
}

test("an empty state follows its own place, not the window", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: baseUrl(),
    locale: "en-US",
    viewport: { width: 1920, height: 1080 },
  });
  const page = await context.newPage();
  await page.goto(GALLERY_PATH);
  const state = page.locator("#kit-wide-lists .empty-state");
  const look = () =>
    state.evaluate((node) => ({
      align: getComputedStyle(node.querySelector(".empty-state__frame") as Element).textAlign,
      icon: (node.querySelector(".empty-state__icon") as HTMLElement).offsetHeight > 0,
      steps: (node.querySelector(".empty-state__steps") as HTMLElement).offsetHeight > 0,
    }));
  const wide = { align: "start", icon: false, steps: true };
  const small = { align: "center", icon: true, steps: false };
  await expect(state).toBeVisible();
  expect(await look()).toEqual(wide);
  const place = (width: string) =>
    state.evaluate((node, value) => {
      (node.parentElement as HTMLElement).style.maxWidth = value;
    }, width);
  await place("400px");
  expect(await look()).toEqual(small);
  await place("600px");
  expect(await look()).toEqual(wide);
  // In a box among others it stays small, however wide the box.
  const compact = page.locator(".empty-state--compact > .empty-state__frame");
  await expect(compact).toHaveCSS("text-align", "center");
  expect((await compact.boundingBox())?.width ?? 0).toBeGreaterThan(600);
  await context.close();
});

/** A case a fraction of a pixel high in the first group, as a text or a table may be. */
async function addBrokenCase(page: Page): Promise<void> {
  await page.locator("#kit-buttons").evaluate((group) => {
    const box = document.createElement("div");
    box.style.cssText = "flex: none; height: 41.37px";
    group.append(box);
  });
}

/** Where the groups start on the page; the first one is the group that grows. */
const starts = (page: Page) =>
  page
    .locator(".kit-gallery__group")
    .evaluateAll((groups) =>
      groups.map((group) => [group.id, group.getBoundingClientRect().top + scrollY] as const),
    );

/** The groups that start between two pixels. */
const broken = async (page: Page) =>
  (await starts(page)).filter(([, top]) => !Number.isInteger(top));

/*
 * A new case in one group leaves the pictures of all others as they are: each group starts on a
 * whole pixel, whatever stands above it, and its pictures show it at a fixed place of the window.
 */
for (const [width, height, scale] of [
  [360, 780, 1],
  [820, 1180, 1],
  [1280, 800, 1],
  [1280, 800, 2],
] as const) {
  test(`a case of a broken height moves no other group by a fraction, ${width} px at ${scale}x`, async ({
    browser,
  }) => {
    const open = async () => {
      const context = await browser.newContext({
        baseURL: baseUrl(),
        locale: "en-US",
        reducedMotion: "reduce",
        viewport: { width, height },
        deviceScaleFactor: scale,
      });
      const page = await context.newPage();
      await page.goto(GALLERY_PATH);
      await expect(page.getByText("Page 1 of 9", { exact: true })).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await expect.poll(() => broken(page)).toEqual([]);
      return { context, page };
    };

    await test.step("every group starts on a whole pixel", async () => {
      const { context, page } = await open();
      const before = await starts(page);
      await addBrokenCase(page);
      // The case, rounded up with what the group already had over, and the gap above it.
      await expect
        .poll(async () => ((await starts(page))[1]?.[1] ?? 0) - (before[1]?.[1] ?? 0))
        .toBeGreaterThan(41);
      await expect.poll(() => broken(page)).toEqual([]);
      const after = await starts(page);
      const moved = after.slice(1).map(([, top], at) => top - (before[at + 1]?.[1] ?? 0));
      expect(new Set(moved).size, "all move by the same").toBe(1);
      await context.close();
    });

    const picture = async (add: boolean, take: (page: Page) => Promise<Buffer>) => {
      const { context, page } = await open();
      await giveRoom(page);
      if (add) {
        await addBrokenCase(page);
        await expect.poll(() => broken(page)).toEqual([]);
      }
      const taken = await take(page);
      await context.close();
      return taken;
    };
    const same = async (name: string, take: (page: Page) => Promise<Buffer>) => {
      const [without, added] = [await picture(false, take), await picture(true, take)];
      expect.soft(without.equals(added), `${name}: the same picture`).toBe(true);
    };

    for (const group of ["files", "toolbar", "popovers"] satisfies Group[]) {
      await test.step(`${group} at rest`, () =>
        same(group, async (page) => {
          await toTop(page, group);
          return await sectionOf(page, group).screenshot({ animations: "disabled" });
        }));
    }
    for (const [group, name] of [
      ["toolbar", "split focus"],
      ["combobox", "popup open"],
      ["popovers", "large open"],
    ]) {
      const step = STEPS.find((one) => one.group === group && one.name === name);
      if (step === undefined) {
        throw new Error(`no step ${group} ${name}`);
      }
      await test.step(`${group} ${name}`, () =>
        same(`${group} ${name}`, async (page) => {
          await step.run(page);
          await onlyGroup(page, step.group);
          return await page.screenshot({ animations: "disabled" });
        }));
    }
  });
}

/**
 * Forced colors (Windows high contrast): the browser puts a box in the color of the page behind
 * the text of a control, unless the control opts out. On the selection's fill that box hid the
 * text: nothing of the fill is left there. Without the box it is everything but the letters.
 */
for (const colorScheme of ["light", "dark"] as const) {
  test(`forced colors, ${colorScheme}: what is chosen is readable`, async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: baseUrl(),
      locale: "en-US",
      colorScheme,
      forcedColors: "active",
      reducedMotion: "reduce",
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    await page.goto(GALLERY_PATH);
    await expect(page.getByRole("heading", { name: "Kit gallery", level: 1 })).toBeVisible();
    const chosen = {
      tab: page.locator('.tabs__tab[aria-selected="true"]:enabled'),
      part: page.locator('.segmented-control__option[aria-checked="true"]:enabled'),
      tag: page.locator('.tag--selectable[aria-pressed="true"]:enabled'),
      "figure tile": page.locator('.figure-tile--button[aria-pressed="true"]'),
    };
    for (const [name, all] of Object.entries(chosen)) {
      const count = await all.count();
      expect(count, name).toBeGreaterThan(0);
      for (let i = 0; i < count; i += 1) {
        const label = `${name} "${await all.nth(i).textContent()}"`;
        expect(await shareBehindText(all.nth(i), "Highlight"), label).toBeGreaterThan(0.5);
      }
    }
    // The option the keys are on, in the list of a select.
    const select = page.getByRole("combobox").and(page.locator("button:enabled")).first();
    // The page scrolls to it first: a list closes when the page scrolls under it.
    await select.evaluate(
      (button) =>
        new Promise<void>((resolve) => {
          button.scrollIntoView({ block: "center" });
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    await select.click();
    const option = page.locator(".select-option--active");
    await expect(option).toHaveCount(1);
    expect(
      await shareBehindText(option.locator(".select-option__label"), "Highlight"),
      "option",
    ).toBeGreaterThan(0.5);
    await page.keyboard.press("Escape");
    await expect(option).toHaveCount(0);
    // The focus ring is a system color as well: these elements keep the colors they are given.
    const ringed = { ...chosen, switch: page.locator(".settings-switch:enabled") };
    for (const [name, all] of Object.entries(ringed)) {
      const one = all.first();
      await one.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(one, name).toBeFocused();
      const ring = await one.evaluate((node) => {
        const { outlineColor, outlineStyle } = getComputedStyle(node);
        return `${outlineStyle} ${outlineColor}`;
      });
      // Inside a part the ring lies on the fill, around the others on the page.
      const color = await systemColor(page, name === "part" ? "HighlightText" : "CanvasText");
      expect(ring, `${name}: focus ring`).toBe(`solid ${color}`);
    }
    await context.close();
  });
}
