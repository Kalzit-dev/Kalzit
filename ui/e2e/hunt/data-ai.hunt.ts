import type { Page } from "@playwright/test";
import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { aiInUse, installedPlugin, loadedCatalog, MOCK_PLUGIN } from "../support/mocks";
import { expect, signInOwner, test } from "../support/test";
import { editor, result, runButton, salesDb, write, writeAndRun } from "./data-help";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/./));

const sse = (events: [string, unknown][]) =>
  events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
const PROVIDER = { name: "Local gateway", kind: "openai", model: "model-1", host: "127.0.0.1" };
const later = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The chat's server: a chat is made, and each question is answered after `delay`. */
async function chatServer(page: Page, delay: number, refuse = false) {
  const now = Date.now();
  const messages: unknown[] = [];
  const chat = () => ({
    id: "c1",
    title: "Hunt chat",
    createdAt: now,
    updatedAt: now,
    expiresAt: now + 86_400_000,
    datasourceIds: [],
    datasources: [],
    messages,
  });
  await page.route(/\/ai\/chats(\?.*)?$/, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: chat() })
      : route.fulfill({ json: { items: [], retentionDays: 30 } }),
  );
  await page.route(/\/ai\/chats\/c1$/, (route) => route.fulfill({ json: chat() }));
  await page.route(/\/ai\/chats\/c1\/messages$/, async (route) => {
    const { text } = route.request().postDataJSON() as { text: string };
    await later(delay);
    if (refuse) {
      await route.fulfill({
        status: 422,
        json: { error: { code: "validation", message: "refused" } },
      });
      return;
    }
    messages.push(
      { seq: messages.length + 1, role: "user", createdAt: now, content: { text } },
      {
        seq: messages.length + 2,
        role: "assistant",
        createdAt: now,
        content: {
          rounds: [{ text: `Answer to ${text}`, calls: [] }],
          outcome: "ok",
          provider: PROVIDER,
        },
      },
    );
    await route.fulfill({
      contentType: "text/event-stream",
      body: sse([
        ["meta", { chatId: "c1", provider: PROVIDER }],
        ["text", { text: `Answer to ${text}` }],
        ["done", { outcome: "ok", usage: { inputTokens: 1, outputTokens: 1 } }],
      ]),
    });
  });
}

test("DATA-30 a follow-up typed while the first answer runs stays in the field", async ({
  page,
}) => {
  await signInOwner(page);
  await aiInUse(page);
  await chatServer(page, 3000);
  await page.goto("/ask");
  const question = page.getByLabel(t("ai.chat.question"));
  await question.fill("first question");
  await page.getByRole("button", { name: t("ai.chat.send"), exact: true }).click();
  await expect(question).toHaveValue("");
  await question.fill("my follow-up, typed while waiting");
  await expect(page.getByText("Answer to first question")).toBeVisible();
  await expect(page).toHaveURL(/chat=c1/);
  await page.waitForTimeout(1000);
  expect(await question.inputValue(), "the follow-up was thrown away").toBe(
    "my follow-up, typed while waiting",
  );
});

test("DATA-31 a refused question does not replace what was typed since", async ({ page }) => {
  await signInOwner(page);
  await aiInUse(page);
  await chatServer(page, 2500, true);
  await page.goto("/ask");
  const question = page.getByLabel(t("ai.chat.question"));
  await question.fill("first question");
  const refused = page.waitForResponse(/\/chats\/c1\/messages$/);
  await page.getByRole("button", { name: t("ai.chat.send"), exact: true }).click();
  await expect(question).toHaveValue("");
  await question.fill("something longer typed meanwhile");
  await refused;
  await page.waitForTimeout(1000);
  expect(await question.inputValue(), "the text typed meanwhile was overwritten").toContain(
    "something longer typed meanwhile",
  );
});

test("DATA-32 the summary of an old result does not stand at a new one", async ({ page }) => {
  const owner = await Api.owner();
  const id = await owner.createSqliteSource(unique("Hunt summary"), salesDb());
  await owner.dispose();
  await signInOwner(page);
  await aiInUse(page);
  await page.route(/\/ai\/datasources(\?.*)?$/, (route) =>
    route.fulfill({ json: { items: [{ datasourceId: id, readable: true, excludedFields: [] }] } }),
  );
  await page.route(/\/ai\/summarize$/, (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: sse([
        ["meta", { provider: PROVIDER, results: [] }],
        ["text", { text: "Summary about old-result." }],
        ["done", { usage: { inputTokens: 1, outputTokens: 1 } }],
      ]),
    }),
  );
  await page.goto(`/explore?source=${id}`);
  await writeAndRun(page, "old-result");
  await page.getByRole("button", { name: t("ai.call.summarize"), exact: true }).click();
  await expect(page.getByText("Summary about old-result.").first()).toBeVisible();
  await writeAndRun(page, "new-result");
  await expect(result(page).getByText("new-result", { exact: true }).first()).toBeVisible();
  const card = page.getByRole("region", { name: t("ai.call.summaryTitleExplore") });
  await expect(card, "'Summary of the result' still tells about the result before").toHaveCount(0);
});

test("DATA-33 a provider's passed test does not count for an address typed later", async ({
  page,
}) => {
  await signInOwner(page);
  await page.route(/\/ai\/provider-test$/, (route) =>
    route.fulfill({ json: { ok: true, latencyMs: 12, reply: "OK" } }),
  );
  await page.goto("/admin/server/ai");
  await page.getByRole("button", { name: t("ai.admin.providers.add") }).first().click();
  const dialog = page.getByRole("dialog", { name: t("ai.admin.dialog.addTitle") });
  await dialog.getByLabel(t("ai.admin.dialog.name")).fill("Hunt");
  await dialog.getByLabel(t("ai.admin.dialog.baseUrl")).fill("http://tested.example.test/v1");
  await dialog.getByLabel(t("ai.admin.dialog.model"), { exact: true }).fill("m");
  await dialog.getByRole("button", { name: t("ai.admin.dialog.test") }).click();
  const ok = dialog.getByText(t("ai.admin.dialog.testOk"));
  await expect(ok).toBeVisible();
  await dialog.getByLabel(t("ai.admin.dialog.baseUrl")).fill("http://never-tested.example.test/v1");
  await page.waitForTimeout(500);
  const text = (await ok.count()) > 0 ? await ok.locator("..").innerText() : "";
  expect(text, "a host nobody tested is said to answer").not.toContain("never-tested");
});

test("DATA-34 an applied draft is in the editor, runs, and Ctrl+Z brings the query back", async ({
  page,
}) => {
  const owner = await Api.owner();
  const id = await owner.createSqliteSource(unique("Hunt draft"), salesDb());
  await owner.dispose();
  await signInOwner(page);
  await aiInUse(page);
  await page.route(/\/ai\/draft$/, (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: sse([
        ["meta", { provider: PROVIDER, schema: false }],
        ["text", { text: "SELECT 'drafted' AS marker" }],
        [
          "done",
          { draft: { sql: "SELECT 'drafted' AS marker" }, draftText: "SELECT 'drafted' AS marker" },
        ],
      ]),
    }),
  );
  await page.goto(`/explore?source=${id}`);
  await write(page, "SELECT 'mine' AS marker");
  // Longer than the editor joins edits into one undo step, as a person takes.
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: t("ai.call.draft"), exact: true }).click();
  await page.getByLabel(t("ai.call.draftLabel")).fill("something");
  await page.getByRole("button", { name: t("ai.call.draftSend") }).click();
  await page.getByRole("button", { name: t("ai.call.apply"), exact: true }).click();
  await expect(editor(page)).toContainText("drafted");
  await runButton(page).click();
  await expect(result(page).getByText("drafted", { exact: true }).first()).toBeVisible();
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(editor(page), "the promised undo of the draft does nothing").toContainText("'mine'");
});

test("DATA-C5 control: the plugin page and the catalog open, search and go back", async ({
  page,
}) => {
  await signInOwner(page);
  await installedPlugin(page);
  await loadedCatalog(page);
  await page.goto("/admin/server/plugins");
  await expect(page.getByText(MOCK_PLUGIN.name).first()).toBeVisible();
  await page.goto(`/admin/server/plugins/${MOCK_PLUGIN.id}`);
  await expect(page.getByRole("heading", { name: MOCK_PLUGIN.name }).first()).toBeVisible();
  await page.goBack();
  await expect(page.getByText(MOCK_PLUGIN.name).first()).toBeVisible();
});
