import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInByRequest, test } from "../support/test";
import { emptyDashboard, person, retitle, told } from "./shell-kit";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/.*/));

async function twoOrgs() {
  const me = await person("editor");
  const owner = await Api.owner();
  const name = unique("Zweitwerk");
  const made = await owner.context.post("/api/admin/orgs", { data: { name, ownerUserId: me.id } });
  expect(made.ok(), await made.text()).toBe(true);
  const second = ((await made.json()) as { id: string }).id;
  const first = owner.orgId;
  await owner.dispose();
  return { me, first, second, name };
}

async function switchIn(page: import("@playwright/test").Page, name: string) {
  await page.locator("button.org-switcher").click();
  await page.getByRole("menuitemradio", { name }).click();
  await expect(page.locator("button.org-switcher")).toContainText(name, { timeout: 15_000 });
}

test("SHELL-24 the organization shown in a tab stays when another tab switches", async ({
  page,
  context,
}) => {
  const { me, name } = await twoOrgs();
  await signInByRequest(page, me.email, me.password);
  await page.goto("/");
  const card = page.locator("button.org-switcher");
  if (!(await card.innerText()).includes("Sunstone")) {
    await switchIn(page, "Sunstone Analytics");
  }
  await page.goto("/dashboards");
  const other = await context.newPage();
  await other.goto("/");
  await switchIn(other, name);
  await page.bringToFront();
  await expect(card).toContainText("Sunstone Analytics");
  await page.locator('nav a[href$="/data-sources"]:visible').first().click();
  await expect(page).toHaveURL(/data-sources/);
  await page.waitForTimeout(3_000);
  await page.screenshot({ path: test.info().outputPath("flipped.png") });
  expect(
    `${(await card.innerText()).replace(/\s+/g, " ")} | ${await told(page)}`,
    "one click on Data sources leaves the organization as it was, or a message tells",
  ).toMatch(/Sunstone Analytics/);
});

test("SHELL-25 an edited dashboard stays open and savable after a switch in another tab", async ({
  page,
  context,
}) => {
  const { me, name } = await twoOrgs();
  const id = await emptyDashboard(unique("Erster Tab"));
  await signInByRequest(page, me.email, me.password);
  await page.goto("/");
  if (!(await page.locator("button.org-switcher").innerText()).includes("Sunstone")) {
    await switchIn(page, "Sunstone Analytics");
  }
  await page.goto(`/dashboards/${id}`);
  const title = unique("Geaendert");
  await retitle(page, title);
  const move = async () => {
    await page.keyboard.press("t");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(3_000);
  };
  // Control: moving the time range keeps the draft.
  await move();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await switchIn(other, name);
  await page.bringToFront();
  await move();
  await page.screenshot({ path: test.info().outputPath("moved.png") });
  const main = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300);
  expect(
    {
      draft: await page.getByRole("heading", { level: 1, name: title }).isVisible(),
      main,
      told: await told(page),
    },
    "the time range moved; the dashboard with its change is still on the screen",
  ).toMatchObject({ draft: true });
});
