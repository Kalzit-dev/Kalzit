import type { Browser, Page } from "@playwright/test";
import { Api, baseUrl, type Member, unique } from "./support/api";
import { seriousViolations } from "./support/axe";
import { t } from "./support/i18n";
import { onOwnServer } from "./support/ownServer";
import { expect, signInByRequest, signInOwner, test } from "./support/test";

/**
 * Comments (board docs/design/blueprint/Together092.dc.html) with two people on one dashboard:
 * what one writes reaches the other without a reload, and a link leads to the thread.
 */

const SWITCH = "collaboration.comments_enabled";
let owner: Api;
let viewer: Member;

// The switch is the whole server's: these run on one of their own.
onOwnServer("comments");
test.describe.configure({ mode: "serial" });

async function setSwitch(value: boolean): Promise<void> {
  const settings = (await (await owner.context.get("/api/admin/settings")).json()) as {
    items: { key: string; version: number }[];
  };
  const version = settings.items.find((item) => item.key === SWITCH)?.version ?? 0;
  const answer = await owner.context.patch(`/api/admin/settings/${SWITCH}`, {
    data: { value, version },
  });
  expect(answer.status()).toBe(200);
}

test.beforeAll(async () => {
  owner = await Api.owner();
  await setSwitch(true);
  viewer = await owner.createMember(unique("Vera Viewer"), "viewer");
});

test.afterAll(async () => {
  await owner.dispose();
});

function dashboard(title: string): Promise<string> {
  return owner.createDashboard({
    schemaVersion: 1,
    title,
    timeRange: { from: "now-6h", to: "now" },
    panels: [
      {
        id: "p1",
        type: "text",
        title: "Inlet",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [],
        options: { content: "Hall B" },
      },
    ],
  });
}

async function asViewer(browser: Browser): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL: baseUrl(), locale: "en-US" });
  const page = await context.newPage();
  await signInByRequest(page, viewer.email, viewer.password);
  return { page, close: () => context.close() };
}

const drawer = (page: Page, title = t("comments.title")) =>
  page.getByRole("complementary", { name: title });

test("two people talk about a panel, and each sees the other's words at once", async ({
  page,
  browser,
}) => {
  const id = await dashboard(unique("Halle B"));
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  const other = await asViewer(browser);
  await other.page.goto(`/dashboards/${id}`);
  await other.page.getByRole("button", { name: t("comments.toolbarCount", { count: 0 }) }).click();
  await expect(drawer(other.page).getByText(t("comments.empty.title"))).toBeVisible();

  // The owner writes about the panel from its menu.
  await page.getByRole("article", { name: "Inlet", exact: true }).hover();
  await page
    .getByRole("button", { name: t("dashboards.panel.menuNamed", { title: "Inlet" }) })
    .click();
  await page.getByRole("menuitem", { name: t("comments.addNamed", { title: "Inlet" }) }).click();
  const side = drawer(page, t("comments.titlePanel", { title: "Inlet" }));
  const field = side.getByRole("textbox", {
    name: t("comments.write.panel", { title: "Inlet" }),
  });
  await expect(field).toBeFocused();
  await field.fill("Too **warm** here");
  await field.press("Enter");
  await expect(side.getByText("warm", { exact: true })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  // The viewer has it without a reload, with the mark on the panel, and answers.
  const theirs = drawer(other.page);
  await expect(theirs.getByText("warm", { exact: true })).toBeVisible();
  await expect(
    other.page.getByRole("button", { name: t("comments.mark.one", { count: 1, title: "Inlet" }) }),
  ).toBeVisible();
  await theirs.getByText("warm", { exact: true }).click();
  const answer = theirs.getByRole("article").getByRole("textbox");
  await answer.fill("Fan replaced");
  await answer.press("Enter");
  // For the owner, who has not chosen the thread, it says that there is an answer.
  await side.getByRole("button", { name: t("comments.answersOne") }).click();
  await expect(side.getByText("Fan replaced")).toBeVisible();

  // Resolved by one: no longer open for the other, who still has the thread selected and sees what
  // became of it instead of losing it while reading. Once they look at all, it is gone.
  await side.getByRole("button", { name: t("comments.resolve") }).click();
  await expect(
    other.page.getByRole("button", { name: t("comments.toolbarCount", { count: 0 }) }),
  ).toBeVisible();
  await expect(
    theirs.getByRole("article").getByRole("button", { name: t("comments.reopen") }),
  ).toBeVisible();
  await theirs.getByRole("tab", { name: t("comments.filter.resolved") }).click();
  await theirs.getByRole("tab", { name: t("comments.filter.open") }).click();
  await expect(theirs.getByText(t("comments.empty.title"))).toBeVisible();
  await other.close();
});

test("a person is found after an @ and mentioned by key", async ({ page }) => {
  const id = await dashboard(unique("Halle D"));
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await page.getByRole("button", { name: t("comments.toolbarCount", { count: 0 }) }).click();
  const side = drawer(page);
  const field = side.getByRole("textbox", { name: t("comments.write.dashboard") });
  await field.pressSequentially("Ask @Vera");
  const list = side.getByRole("listbox", { name: t("comments.mention.title") });
  const entry = list.getByRole("option").filter({ hasText: viewer.name });
  await expect(entry).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  // Another test's Vera may be listed first.
  for (let step = 0; step < 8 && (await entry.getAttribute("aria-selected")) !== "true"; step++) {
    await field.press("ArrowDown");
  }
  await field.press("Enter");
  await expect(field).toHaveValue(`Ask @${viewer.name} `);
  await expect(field).toBeFocused();
  await field.press("Enter");
  await expect(side.getByRole("article").getByText(`@${viewer.name}`)).toBeVisible();

  // In an answer at the end of a low window the list comes into view by itself.
  await page.setViewportSize({ width: 1280, height: 600 });
  await side.getByRole("article").getByText("Ask").click();
  await side.getByRole("article").getByRole("textbox").pressSequentially("And @Vera");
  await expect(list.getByRole("option").last()).toBeInViewport({ ratio: 1 });
});

test("a link opens its thread, and a phone shows it as a sheet", async ({ page }) => {
  const id = await dashboard(unique("Halle C"));
  const answer = await owner.context.post(`/api/orgs/${owner.orgId}/dashboards/${id}/comments`, {
    data: { text: "See here" },
  });
  expect(answer.status()).toBe(201);
  const { thread } = (await answer.json()) as { thread: { id: string } };
  // Beside the panels the field to write stays in the window, however many threads there are.
  for (let n = 1; n <= 8; n++) {
    await owner.context.post(`/api/orgs/${owner.orgId}/dashboards/${id}/comments`, {
      data: { text: `Another question, number ${n}` },
    });
  }
  await signInByRequest(page, viewer.email, viewer.password);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/dashboards/${id}?comment=${thread.id}`);
  const column = drawer(page);
  await expect(column.getByText("See here")).toBeInViewport();
  await expect(column.getByRole("button", { name: t("comments.write.send") })).toBeInViewport({
    ratio: 1,
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/dashboards/${id}?comment=${thread.id}`);
  const sheet = page.getByRole("dialog", { name: t("comments.title") });
  await expect(sheet.getByText("See here")).toBeVisible();
  await expect(page).not.toHaveURL(/comment=/);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(360);
});
