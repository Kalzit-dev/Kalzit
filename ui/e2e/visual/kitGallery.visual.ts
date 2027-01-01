import type { Page } from "@playwright/test";
import { test as base, expect } from "../support/test";
import { expectPicture } from "./compare";
import {
  EXTRA_THEMES,
  GALLERY_PATH,
  GROUPS,
  type Group,
  giveRoom,
  kitProject,
  onlyGroup,
  restName,
  STEPS,
  sectionOf,
  stepName,
  toTop,
} from "./kitGallery";
import { readSeed, type Seed } from "./seed";
import { loaded, reverseSheets, settle, stageContext, stagePage } from "./stage";
import { COMPARABLE, NOT_COMPARABLE, shotName, THEMES, WIDTHS } from "./variants";

/**
 * The kit gallery (ui/src/kitGallery, board KitCss087 frames 9 and 13) in the visual comparison:
 * every group of kit components at rest and every state that needs a hover, a key or a click, in
 * light and dark at the width of the project (`kit 360`, `kit 1280`, `kit 1280@2x`), and at 1280
 * once in each further theme. The groups are compared with the style sheets in reverse order, too,
 * as the screens are (screens.visual.ts). The page is its own small build next to the app's
 * (scripts/kit-gallery.mjs), in the e2e and visual builds only.
 */

const test = base.extend<object, { seed: Seed }>({
  seed: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures a function takes from this pattern
    async ({}, use) => {
      await use(readSeed());
    },
    { scope: "worker" },
  ],
});

test.skip(!COMPARABLE, NOT_COMPARABLE);

function currentWidth() {
  const width = WIDTHS.find((candidate) => kitProject(candidate) === test.info().project.name);
  if (width === undefined) {
    throw new Error(`no width for the project ${test.info().project.name}`);
  }
  return width;
}

/** The gallery in a theme: a variant on its side of Light and Dark, or one of those two. */
async function openGallery(page: Page, scheme: "light" | "dark", variant?: string) {
  await stagePage(page);
  if (variant !== undefined) {
    // Read by public/theme-boot.js before the first paint.
    const key = scheme === "light" ? "kalzit.themeLight" : "kalzit.themeDark";
    await page.addInitScript(
      ([name, value]) => window.localStorage.setItem(name as string, value as string),
      [key, variant],
    );
  }
  await page.emulateMedia({ colorScheme: scheme });
  await page.goto(GALLERY_PATH);
  await expect(page.getByRole("heading", { name: "Kit gallery", level: 1 })).toBeVisible();
  // It waits until the page is loaded, too.
  await settle(page);
  await giveRoom(page);
}

/** How many groups one test takes from one page: enough to share its load, few enough to be short. */
const PER_TEST = 13;

const SHARES: readonly (readonly Group[])[] = Array.from(
  { length: Math.ceil(GROUPS.length / PER_TEST) },
  (_, at) => GROUPS.slice(at * PER_TEST, (at + 1) * PER_TEST),
);

const REST_THEMES = [
  ...THEMES.map((theme) => ({ name: theme, scheme: theme, variant: undefined })),
  ...EXTRA_THEMES.map((theme) => ({ ...theme, variant: theme.name })),
];

// The page is large and loads slowly, so it opens once per theme and share of the groups, and its
// style sheets turn around once for all of them.
for (const theme of REST_THEMES) {
  for (const groups of SHARES) {
    test(`kit ${groups[0]} to ${groups.at(-1)} at rest, ${theme.name}`, async ({
      page,
      seed,
      consoleGuard,
    }) => {
      const width = currentWidth();
      test.skip(
        theme.variant !== undefined && width.name !== "1280",
        "the further themes are taken at 1280 only (kitPictures)",
      );
      await stageContext(page.context(), seed.frozen);
      await openGallery(page, theme.scheme, theme.variant);
      const compare = async () => {
        for (const group of groups) {
          await expectGroup(page, group, shotName(width, restName(group), theme.name));
        }
      };
      await compare();
      // The same pictures with the style sheets in reverse order (board KitCss087, frame 11): equal
      // to the baselines pixel for pixel. Not while baselines are written.
      if (test.info().config.updateSnapshots === "none") {
        const sheets = await reverseSheets(page, { keepStyles: false });
        await test.step(`reversed sheets: ${sheets.join(", ")}`, compare);
      }
      await consoleGuard.drain();
    });
  }
}

/**
 * A group at the top of the window, whatever stands above it: a dotted line is drawn a shade
 * lighter or darker by its place in the window.
 */
async function expectGroup(page: Page, group: Group, name: string[]): Promise<void> {
  await toTop(page, group);
  await expectPicture(sectionOf(page, group), name);
}

for (const step of STEPS) {
  test(`${stepName(step)}`, async ({ page, seed, consoleGuard }) => {
    const width = currentWidth();
    await stageContext(page.context(), seed.frozen);
    let tab = page;
    for (const [index, theme] of THEMES.entries()) {
      if (index > 0) {
        const next = await page.context().newPage();
        await tab.close();
        tab = next;
      }
      await openGallery(tab, theme);
      await step.run(tab);
      // Not settle(): that moves the pointer away, and the state may be the pointer on a part.
      await loaded(tab);
      // The window as it is: the group and what the state opened in it, without its neighbours.
      await onlyGroup(tab, step.group);
      await expectPicture(tab, shotName(width, stepName(step), theme));
    }
    await consoleGuard.drain();
  });
}
