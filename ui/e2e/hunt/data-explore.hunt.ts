import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import { fillQuery } from "../support/ui";
import {
  analysisModel,
  editor,
  heading,
  marker,
  openSaved,
  pickRange,
  result,
  runButton,
  sourceSelect,
  twoSources,
  write,
  writeAndRun,
} from "./data-help";

test.use({ sentinels: false });
// Each test asserts one thing; what the page logs is looked at in the random series.
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/./));

test("DATA-1 going back from one saved analysis to another keeps or asks about unsaved changes", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  const [one, two] = [unique("Hunt one"), unique("Hunt two")];
  const id = await owner.createAnalysis(analysisModel(one, a.id, marker("stored-one")));
  await owner.createAnalysis(analysisModel(two, a.id, marker("stored-two")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${id}`);
  await expect(heading(page, one)).toBeVisible();
  await openSaved(page, two);
  await expect(result(page).getByText("stored-two", { exact: true }).first()).toBeVisible();
  await write(page, marker("unsaved-work"));
  await expect(page.getByText(t("analyses.explore.changed"), { exact: true })).toBeVisible();
  await page.goBack();
  await page.waitForTimeout(2000);
  const asked = await page.getByRole("dialog", { name: t("analyses.leave.title") }).isVisible();
  const text = await editor(page).innerText();
  expect(
    asked || text.includes("unsaved-work"),
    `Back dropped the unsaved query without asking; the editor now holds: ${text}`,
  ).toBe(true);
});

test("DATA-1b the Explore breadcrumb and then Back keep or ask about unsaved changes", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  const one = unique("Hunt crumb");
  const id = await owner.createAnalysis(analysisModel(one, a.id, marker("stored-one")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${id}`);
  await expect(result(page).getByText("stored-one", { exact: true }).first()).toBeVisible();
  await write(page, marker("unsaved-work"));
  await page
    .getByRole("navigation", { name: t("shell.breadcrumbs") })
    .getByRole("link", { name: t("explore.title"), exact: true })
    .click();
  await expect(heading(page, one)).toHaveCount(0);
  await expect(editor(page)).toContainText("unsaved-work");
  await page.goBack();
  await page.waitForTimeout(2000);
  const asked = await page.getByRole("dialog", { name: t("analyses.leave.title") }).isVisible();
  const text = await editor(page).innerText();
  expect(
    asked || text.includes("unsaved-work"),
    `Back dropped the unsaved query without asking; the editor now holds: ${text}`,
  ).toBe(true);
});

test("DATA-2a a panel added after switching the source is not named after the wrong source", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a, b } = await twoSources(owner);
  await signInOwner(page);
  await page.goto(`/explore?source=${a.id}`);
  await writeAndRun(page, "from-alpha");
  await selectOption(sourceSelect(page), { label: b.name });
  await expect(sourceSelect(page)).toContainText(b.name);
  const add = page
    .getByRole("complementary", { name: t("explore.aside") })
    .getByRole("button", { name: t("explore.addToDashboard") });
  if ((await add.count()) === 0 || (await add.isDisabled())) {
    // Nothing of the old source is offered any more: correct.
    await owner.dispose();
    return;
  }
  await add.click();
  const dialog = page.getByRole("dialog", { name: t("explore.add.title") });
  await dialog.getByLabel(t("explore.add.new")).check();
  await dialog.getByLabel(t("dashboards.new.titleLabel")).fill(unique("Hunt board"));
  await dialog.getByRole("button", { name: t("explore.add.submit") }).click();
  await expect(page).toHaveURL(/\/dashboards\/[0-9a-f-]+/);
  const id = new URL(page.url()).pathname.split("/").pop();
  const stored = (await (
    await owner.context.get(`/api/orgs/${owner.orgId}/dashboards/${id}`)
  ).json()) as { model: { panels: { title: string; targets: { datasourceId: string }[] }[] } };
  await owner.dispose();
  const panel = stored.model.panels[0];
  const name = panel?.targets[0]?.datasourceId === a.id ? a.name : b.name;
  expect(panel?.title, "the panel is named after the source it does not read").toBe(name);
});

test("DATA-2b an export after switching the source is not titled with the wrong source", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a, b } = await twoSources(owner);
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?source=${a.id}`);
  await writeAndRun(page, "from-alpha");
  await selectOption(sourceSelect(page), { label: b.name });
  const button = page.getByRole("button", { name: t("analysis.export.button"), exact: true });
  if ((await button.count()) === 0 || (await button.isDisabled())) return;
  await button.click();
  const dialog = page.getByRole("dialog", { name: t("analysis.export.title") });
  const sent = page.waitForRequest((r) => r.method() === "POST" && /export/.test(r.url()));
  await dialog.getByRole("button", { name: t("analysis.export.submit"), exact: true }).click();
  const body = (await sent).postDataJSON() as {
    title: string;
    queries: { datasourceId: string }[];
  };
  expect(body.queries[0]?.datasourceId).toBe(a.id);
  expect(body.title, "the file with Alpha's rows is titled Beta").toBe(a.name);
});

test("DATA-3 'take into the query' after switching the source does not put the old source's query there", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a, b } = await twoSources(owner);
  const title = unique("Hunt group");
  const id = await owner.createAnalysis(
    analysisModel(title, a.id, "SELECT region, amount FROM sales WHERE 'alpha' = 'alpha'", {
      steps: [
        {
          id: "s1",
          type: "group",
          frame: "A",
          by: ["region"],
          aggregations: [{ field: "amount", op: "sum" }],
        },
      ],
    }),
  );
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${id}`);
  const take = page.getByRole("button", { name: t("explore.guide.takeOver") });
  await expect(take).toBeVisible();
  await selectOption(sourceSelect(page), { label: b.name });
  await write(page, "SELECT region, amount FROM sales WHERE 'beta' = 'beta'");
  if ((await take.count()) === 0) return;
  const ran = page.waitForRequest((r) => r.method() === "POST" && /\/query$/.test(r.url()));
  await take.click();
  const body = (await ran).postDataJSON() as {
    queries: { datasourceId: string; query: { sql: string } }[];
  };
  expect(body.queries[0]?.datasourceId).toBe(b.id);
  expect(
    body.queries[0]?.query.sql,
    "the query written for Beta was replaced by Alpha's and ran on Beta",
  ).toContain("'beta'");
});

test("DATA-4 a shared link of a saved analysis keeps the time range on screen", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  const title = unique("Hunt share");
  const id = await owner.createAnalysis(analysisModel(title, a.id, marker("shared")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${id}`);
  await expect(result(page).getByText("shared", { exact: true }).first()).toBeVisible();
  await pickRange(page, "dashboards.time.last1h", "dashboards.time.last7d");
  const picked = page.getByRole("button", {
    name: new RegExp(t("dashboards.time.buttonLabel", { range: t("dashboards.time.last7d") })),
  });
  await expect(picked).toBeVisible();
  await page.getByRole("button", { name: t("explore.share.button"), exact: true }).click();
  await expect(page.getByText(t("explore.share.copied"))).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toContain("/explore?");
  await page.goto(url);
  await expect(editor(page)).toContainText("shared");
  await expect(picked, "the link opens with another time range than the one shared").toBeVisible();
});

test("DATA-5 opening a saved analysis again shows the version stored now", async ({ page }) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  const title = unique("Hunt stale");
  const id = await owner.createAnalysis(analysisModel(title, a.id, marker("version-one")));
  await signInOwner(page);
  await page.goto(`/explore?analysis=${id}`);
  await expect(result(page).getByText("version-one", { exact: true }).first()).toBeVisible();
  // Off to the list; meanwhile a colleague saves a new version.
  await page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("analyses.nav"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore\/saved/);
  const put = await owner.context.put(`/api/orgs/${owner.orgId}/analyses/${id}`, {
    data: { model: analysisModel(title, a.id, marker("version-two")), version: 1 },
  });
  expect(put.status()).toBe(200);
  await owner.dispose();
  await page.getByRole("searchbox", { name: t("analyses.list.search") }).fill(title);
  await page
    .getByRole("link", { name: t("analyses.row.openNamed", { title }), exact: true })
    .click();
  await expect(heading(page, title)).toBeVisible();
  await expect(
    editor(page),
    "the old version from the cache was opened and run, not the stored one",
  ).toContainText("version-two");
});

test("DATA-6 'cannot be opened here' goes away once another query runs", async ({ page }) => {
  const owner = await Api.owner();
  const { a, b } = await twoSources(owner);
  const id = await owner.createAnalysis(
    analysisModel(unique("Hunt gone"), a.id, marker("gone")),
  );
  const gone = await owner.context.delete(`/api/orgs/${owner.orgId}/datasources/${a.id}`);
  expect(gone.ok()).toBe(true);
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${id}`);
  const refusal = page.getByText(t("analyses.explore.noSource"));
  await expect(refusal).toBeVisible();
  await page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("explore.nav"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore$/);
  await selectOption(sourceSelect(page), { label: b.name });
  await writeAndRun(page, "works-fine");
  await expect(refusal, "the refusal of the analysis stays above a query that works").toHaveCount(0);
});

test("DATA-7 a query loaded from the history can be taken back like one from the guide", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?source=${a.id}`);
  const ran = unique("ran").replaceAll(" ", "-");
  await writeAndRun(page, ran);
  await write(page, marker("long-draft-not-run"));
  await page.getByRole("button", { name: t("explore.history.button"), exact: true }).click();
  await page
    .getByRole("list", { name: t("explore.history.title") })
    .getByRole("button", { name: new RegExp(`^${t("explore.history.load")}.*${ran}`) })
    .first()
    .click();
  await expect(editor(page)).toContainText(ran);
  const undo = page.getByRole("button", { name: t("common.undo"), exact: true });
  await page.waitForTimeout(500);
  if ((await undo.count()) > 0) {
    await undo.click();
  } else {
    await editor(page).click();
    await page.keyboard.press("ControlOrMeta+Z");
  }
  await expect(editor(page), "the draft is gone: no Undo, and Ctrl+Z does nothing").toContainText(
    "long-draft-not-run",
  );
});

test("DATA-8a running a query without a connection says so", async ({ page, context }) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?source=${a.id}`);
  await writeAndRun(page, "online-before");
  await context.setOffline(true);
  await write(page, marker("while-offline"));
  await runButton(page).click();
  await page.waitForTimeout(8000);
  const alerts = await page.getByRole("alert").allInnerTexts();
  const shown = await result(page).innerText();
  await context.setOffline(false);
  await expect(result(page).getByText("while-offline", { exact: true }).first()).toBeVisible();
  expect(
    alerts.join(" ").trim() !== "" || /connect|reach|offline|network/i.test(shown),
    `no word about the lost connection after 8 s; the result shows: ${shown}`,
  ).toBe(true);
});

test("DATA-8b saving without a connection ends with an answer", async ({ page, context }) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  const title = unique("Hunt offline");
  const id = await owner.createAnalysis(analysisModel(title, a.id, marker("stored")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${id}`);
  await expect(result(page).getByText("stored", { exact: true }).first()).toBeVisible();
  await write(page, marker("changed-offline"));
  await context.setOffline(true);
  const save = page.getByRole("button", { name: t("analyses.explore.save"), exact: true });
  await save.click();
  await page.waitForTimeout(8000);
  const alerts = (await page.getByRole("alert").allInnerTexts()).join(" ").trim();
  const busy = await save.isDisabled();
  await context.setOffline(false);
  expect(
    alerts !== "" || !busy,
    "Save stays grey without a word while the connection is gone",
  ).toBe(true);
});

test("DATA-8c a server that answers is used even when the browser reports no network", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?source=${a.id}`);
  await writeAndRun(page, "before");
  // What Chromium sends when the last network interface goes; localhost still answers.
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  expect(await page.evaluate(async () => (await fetch("/api/me")).status)).toBe(200);
  await write(page, marker("still-reachable"));
  await runButton(page).click();
  await expect(
    result(page).getByText("still-reachable", { exact: true }).first(),
    "the query is never sent although the server answers",
  ).toBeVisible();
});

test("DATA-C1 control: a slow answer of source A never lands under source B", async ({ page }) => {
  const owner = await Api.owner();
  const { a, b } = await twoSources(owner);
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?source=${a.id}`);
  await page.route(/\/api\/orgs\/[^/]+\/query$/, async (route) => {
    if (route.request().postData()?.includes("slow-alpha")) {
      await new Promise((done) => setTimeout(done, 3000));
    }
    await route.continue().catch(() => undefined);
  });
  await write(page, marker("slow-alpha"));
  await runButton(page).click();
  await selectOption(sourceSelect(page), { label: b.name });
  await fillQuery(page, marker("fast-beta"));
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(result(page).getByText("fast-beta", { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(3500);
  await expect(result(page).getByText("fast-beta", { exact: true }).first()).toBeVisible();
  await expect(result(page).getByText("slow-alpha")).toHaveCount(0);
});

test("DATA-C2 control: a double click on Save makes one analysis, and typing during a save stays", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  await signInOwner(page);
  await page.goto(`/explore?source=${a.id}`);
  await writeAndRun(page, "first");
  await page.getByRole("button", { name: t("analyses.explore.save"), exact: true }).click();
  const title = unique("Hunt twice");
  const dialog = page.getByRole("dialog", { name: t("analyses.save.title") });
  await dialog.getByRole("textbox", { name: t("analyses.save.name") }).fill(title);
  await dialog.getByRole("button", { name: t("analyses.save.submit"), exact: true }).dblclick();
  await expect(heading(page, title)).toBeVisible();
  const list = (await (
    await owner.context.get(`/api/orgs/${owner.orgId}/analyses?q=${encodeURIComponent(title)}`)
  ).json()) as { items: unknown[] };
  expect(list.items).toHaveLength(1);
  await page.route(/\/analyses\/[0-9a-f-]+$/, async (route) => {
    if (route.request().method() === "PUT") await new Promise((done) => setTimeout(done, 2000));
    await route.continue();
  });
  await write(page, marker("second"));
  await page.keyboard.press("ControlOrMeta+S");
  await write(page, marker("third"));
  await expect(page.getByText(t("analyses.explore.savedToast", { title }))).toBeVisible();
  await expect(editor(page)).toContainText("third");
  await expect(page.getByText(t("analyses.explore.changed"), { exact: true })).toBeVisible();
  await owner.dispose();
});

test("DATA-C3 control: two tabs on one analysis, the second save asks", async ({
  page,
  context,
}) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  const title = unique("Hunt tabs");
  const id = await owner.createAnalysis(analysisModel(title, a.id, marker("stored")));
  await signInOwner(page);
  const other = await context.newPage();
  for (const p of [page, other]) {
    await p.goto(`/explore?analysis=${id}`);
    await expect(result(p).getByText("stored", { exact: true }).first()).toBeVisible();
  }
  await write(page, marker("tab-one"));
  await page.keyboard.press("ControlOrMeta+S");
  await expect(page.getByText(t("analyses.explore.savedToast", { title }))).toBeVisible();
  await write(other, marker("tab-two"));
  await other.keyboard.press("ControlOrMeta+S");
  const conflict = other.getByRole("dialog", { name: t("analyses.conflict.title") });
  await expect(conflict).toBeVisible();
  await conflict.getByRole("button", { name: t("analyses.conflict.overwrite") }).click();
  await expect(other.getByText(t("analyses.explore.savedToast", { title }))).toBeVisible();
  const stored = await (
    await owner.context.get(`/api/orgs/${owner.orgId}/analyses/${id}`)
  ).text();
  expect(stored).toContain("tab-two");
  await owner.dispose();
});

test("DATA-9 a session that ends in the middle does not cost the query being written", async ({
  page,
}) => {
  const owner = await Api.owner();
  const { a } = await twoSources(owner);
  const title = unique("Hunt session");
  const id = await owner.createAnalysis(analysisModel(title, a.id, marker("stored")));
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?analysis=${id}`);
  await expect(result(page).getByText("stored", { exact: true }).first()).toBeVisible();
  await write(page, marker("half-an-hour-of-work"));
  await page.context().clearCookies();
  await runButton(page).click();
  await page.waitForTimeout(4000);
  // Signing in again: whatever way the page offers, the work has to be there afterwards.
  const email = page.getByLabel(t("access.login.email"));
  await expect(email).toBeVisible();
  const { OWNER } = await import("../support/api");
  await email.fill(OWNER.email);
  await page.getByLabel(t("access.login.password"), { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: t("access.login.submit") }).click();
  await expect(editor(page)).toBeVisible();
  await expect(editor(page), "the unsaved query is gone after signing in again").toContainText(
    "half-an-hour-of-work",
  );
});
