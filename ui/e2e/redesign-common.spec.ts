import { enableSwitches } from "./support/switches";
import { expect, signInOwner, test } from "./support/test";
import { GALLERY_PATH } from "./visual/kitGallery";

/**
 * The common parts of board Redesign089 (step 1): the save bar and the state strip in the kit
 * gallery, on a wide screen and as the phone's bottom bar, and the feature switch the rebuilt
 * screens of Berichte and Alerting stay behind until their areas are done.
 */

test("the save bar says what is changed and on a phone spans the width with large buttons", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(GALLERY_PATH);
  // Each bar is a region of its own name, so the gallery's three stay apart for screen readers.
  const bar = (name: string) => page.getByRole("region", { name, exact: true });
  await expect(bar("Save, two changes")).toContainText("2 unsaved changes: Range, Recipients.");
  await expect(bar("Save, new item").getByRole("button", { name: "Create report" })).toBeVisible();
  // On a wide screen the action meant for phones is not there.
  await expect(
    bar("Save, with a phone action").getByRole("button", { name: "Evaluate now" }),
  ).toBeHidden();

  await page.setViewportSize({ width: 360, height: 780 });
  const second = bar("Save, with a phone action");
  await expect(second.getByRole("button", { name: "Evaluate now" })).toBeVisible();
  for (const name of ["Evaluate now", "Discard", "Save"]) {
    const box = await second.getByRole("button", { name, exact: true }).boundingBox();
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
  }
});

test("the state strip says every stretch in words", async ({ page }) => {
  await page.goto(GALLERY_PATH);
  await expect(
    page.getByText(
      "OK from 00:00 to 09:00; Pending from 09:00 to 10:00; Firing from 10:00 to 14:00",
      { exact: false },
    ),
  ).toBeAttached();
});

test("a feature switch is off on main and the e2e flows can turn it on", async ({ page }) => {
  await signInOwner(page);
  expect(await page.evaluate(() => window.localStorage.getItem("kalzit.switches"))).toBeNull();
  await enableSwitches(page, "reports");
  await page.goto("/reports");
  expect(await page.evaluate(() => window.localStorage.getItem("kalzit.switches"))).toBe("reports");
});
