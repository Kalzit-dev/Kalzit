import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Api, fixturesDir, SQL, unique } from "./support/api";
import { t } from "./support/i18n";
import { selectOption } from "./support/select";
import { expect, test } from "./support/test";
import { fillQuery } from "./support/ui";

const EXPLANATION = "The query lists every region of the sales table once, in alphabetical order.";
const SUMMARY = "There are four regions: Nord, Ost, Süd and West.";

/** An answer of Ask far longer than the window, written word by word over about two seconds. */
const LONG_QUESTION = "Tell me everything about the regions.";
const LONG_ANSWER = Array.from(
  { length: 40 },
  (_, index) => `Paragraph ${index + 1} says something about the regions of the sales table.\n\n`,
);

interface MockProvider {
  baseUrl: string;
  /** The user messages of every request, in order. */
  prompts: string[];
  close: () => Promise<void>;
}

/**
 * A stand-in for an OpenAI-compatible provider (chat completions, streamed): it answers the
 * connection test with "OK", an explanation and a summary with fixed texts, and keeps what it
 * was sent.
 */
async function mockProvider(): Promise<MockProvider> {
  const prompts: string[] = [];
  const server: Server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => {
      raw += chunk.toString("utf8");
    });
    request.on("end", async () => {
      const body = JSON.parse(raw === "" ? "{}" : raw) as {
        messages?: { role: string; content: unknown }[];
      };
      const user = (body.messages ?? [])
        .filter((message) => message.role === "user")
        .map((message) => (typeof message.content === "string" ? message.content : ""))
        .join("\n");
      prompts.push(user);
      const text = user.includes("Explain this query")
        ? EXPLANATION
        : user.includes("Summarize this result")
          ? SUMMARY
          : "OK";
      const half = Math.ceil(text.length / 2);
      const long = user.includes(LONG_QUESTION);
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const part of long ? LONG_ANSWER : [text.slice(0, half), text.slice(half)]) {
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
        if (long) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      response.write(
        `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 12 } })}\n\n`,
      );
      response.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    prompts,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** Sets a server setting through the API, as the settings page does. */
async function setServerSetting(api: Api, key: string, value: unknown): Promise<void> {
  const list = (await (await api.context.get("/api/admin/settings")).json()) as {
    items: { key: string; version: number }[];
  };
  const version = list.items.find((item) => item.key === key)?.version ?? 0;
  const response = await api.context.patch(`/api/admin/settings/${key}`, {
    data: { value, version },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

test("an admin connects a provider and turns AI on; Explore explains a query and summarizes its result", async ({
  pageAs,
  consoleGuard,
}) => {
  // The server refuses "Don't verify certificate" for an http:// address with 422, which the
  // browser logs.
  consoleGuard.allow(/status of 422 .*\/ai\/provider-test\)?$/);
  const mock = await mockProvider();
  // A server admin with an organization of their own: only this organization gets a provider,
  // so while AI is on here, the organizations of the other tests still show nothing of it.
  const owner = await Api.owner();
  const name = unique("Kim KI");
  const email = `${name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@kalzit.test`;
  const password = `pw-${Math.random().toString(36).slice(2)}-e2e`;
  // Making a server admin takes a server admin's confirmed second factor (`ROOT`).
  const root = await Api.root();
  const user = await root.post("/api/admin/users", {
    data: { name, email, password, isServerAdmin: true },
  });
  expect(user.ok(), await user.text()).toBe(true);
  const userId = ((await user.json()) as { id: string }).id;
  await root.dispose();
  const org = await owner.context.post("/api/admin/orgs", {
    data: { name: unique("KI Labor"), ownerUserId: userId },
  });
  expect(org.ok(), await org.text()).toBe(true);
  const admin = await Api.signIn(email, password);
  const sourceName = unique("KI Umsätze");
  const sourceId = await admin.createSqliteSource(sourceName, join(fixturesDir(), "sales.db"));

  try {
    const page = await pageAs(email, password);

    // Off: Explore has no AI buttons.
    await page.goto(`/explore?source=${sourceId}`);
    await selectOption(page.getByLabel(t("explore.datasource")), { label: sourceName });
    await fillQuery(page, SQL.regions);
    await expect(page.getByRole("button", { name: t("ai.call.explain") })).toHaveCount(0);

    // The organization's own provider: entered, tested (which stores nothing), saved after the
    // server's own test passed.
    await page.goto("/admin/org/ai");
    await page
      .getByRole("button", { name: t("ai.admin.providers.add") })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: t("ai.admin.dialog.addTitle") });
    await dialog.getByLabel(t("ai.admin.dialog.name")).fill("Lokal");
    await dialog.getByLabel(t("ai.admin.dialog.baseUrl")).fill(mock.baseUrl);
    await dialog.getByLabel(t("ai.admin.dialog.model"), { exact: true }).fill("modell-1");
    // "Don't verify certificate" is off; on, it warns, and the server refuses it for http://.
    const skip = dialog.getByRole("checkbox", { name: t("datasources.settings.tlsSkipVerify") });
    await expect(skip).not.toBeChecked();
    await skip.check();
    await expect(dialog.getByText(t("ai.admin.dialog.tlsSkipWarning"))).toBeVisible();
    await dialog.getByRole("button", { name: t("ai.admin.dialog.test") }).click();
    await expect(dialog.getByText(t("ai.reason.ai.tls_skip_needs_https"))).toBeVisible();
    await expect(skip).toHaveAttribute("aria-invalid", "true");
    await skip.uncheck();
    await expect(dialog.getByText(t("ai.admin.dialog.tlsSkipWarning"))).toHaveCount(0);
    await dialog.getByRole("button", { name: t("ai.admin.dialog.test") }).click();
    await expect(dialog.getByText(t("ai.admin.dialog.testOk"))).toBeVisible();
    await dialog.getByRole("button", { name: t("ai.admin.dialog.save") }).click();
    await expect(dialog).toBeHidden();

    // The server switch turns on now that a provider in effect passed its test.
    await page.goto("/admin/server/ai");
    const enabled = page.getByRole("switch", { name: t("admin.settings.ai.enabled.label") });
    // The row applies on the server's answer, so the box turns on after it, not on the click.
    await enabled.click();
    // On, the switch moves into the status strip, with since when and by whom.
    const strip = page.getByRole("region", { name: t("ai.admin.status.label") });
    await expect(strip.getByRole("switch", { name: t("ai.admin.status.ai") })).toBeChecked();

    // The source is opened to AI where it is configured.
    await page.goto(`/data-sources/${sourceId}`);
    const access = page.getByRole("switch", { name: t("ai.source.readable") });
    await access.click();
    await expect(access).toBeChecked();

    // Explain: the first call shows the notice, then the answer streams in.
    await page.goto(`/explore?source=${sourceId}`);
    await selectOption(page.getByLabel(t("explore.datasource")), { label: sourceName });
    await fillQuery(page, SQL.regions);
    await page.getByRole("button", { name: t("ai.call.explain") }).click();
    const notice = page.getByRole("dialog", { name: t("ai.notice.title") });
    await expect(notice).toContainText("127.0.0.1");
    await notice.getByRole("button", { name: t("ai.notice.confirm") }).click();
    const explanation = page.getByRole("region", { name: t("ai.call.explanationTitle") });
    await expect(explanation).toContainText(EXPLANATION);
    await expect(explanation).toContainText(t("ai.call.sentSchema"));

    // Summarize the result of the run.
    await page.getByRole("button", { name: t("explore.run") }).click();
    const result = page.getByRole("region", { name: t("explore.result") });
    await expect(result.getByText("Nord").first()).toBeVisible();
    // In the row, or in its menu where the row is narrow.
    await result.getByRole("button", { name: t("explore.bar.more"), exact: true }).click();
    await page.getByRole("menuitem", { name: t("ai.call.summarize") }).click();
    const summary = page.getByRole("region", { name: t("ai.call.summaryTitleExplore") });
    await expect(summary).toContainText(SUMMARY);

    // What went to the provider: the query as data, the schema, the result rows in a block.
    const [explainPrompt, summaryPrompt] = mock.prompts.filter(
      (p) => p !== "Reply with the single word OK.",
    );
    expect(explainPrompt).toContain(`<kalzit:query>\n${SQL.regions}\n</kalzit:query>`);
    expect(explainPrompt).toContain("<kalzit:schema>");
    expect(summaryPrompt).toContain("<kalzit:result>");
    expect(summaryPrompt).toContain("Nord");

    // Ask: the question moves to the top and stays there while a long answer grows below it, and
    // the field keeps what is typed meanwhile, also when the new chat gets its address (DATA-30).
    await page.goto("/ask");
    const field = page.getByLabel(t("ai.chat.question"));
    const send = page.getByRole("button", { name: t("ai.chat.send"), exact: true });
    const helpful = page.getByRole("button", { name: t("ai.chat.helpful"), exact: true });
    const questions = page.getByRole("heading", { name: LONG_QUESTION, level: 2 });
    await field.fill(LONG_QUESTION);
    await send.click();
    await expect(page.getByRole("button", { name: t("ai.chat.stop"), exact: true })).toBeVisible();
    await field.fill("And the next one");
    await expect(page).toHaveURL(/chat=/);
    await expect(helpful).toHaveCount(1);
    await expect(questions).toBeInViewport({ ratio: 1 });
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(field).toHaveValue("And the next one");
    // The end is more than a screen away: one press leads there.
    await expect(helpful).not.toBeInViewport();
    await page.getByRole("button", { name: t("ai.chat.toEnd"), exact: true }).click();
    await expect(helpful).toBeInViewport({ ratio: 1 });

    // The next question moves to the top as well; who scrolls up then stays where they read.
    await field.fill(LONG_QUESTION);
    await send.click();
    await expect(page.getByRole("button", { name: t("ai.chat.stop"), exact: true })).toBeVisible();
    await expect(questions.nth(1)).toBeInViewport({ ratio: 1 });
    const scroller = page.locator(".shell__main");
    await page.locator(".ask").hover();
    await page.mouse.wheel(0, -600);
    await expect(questions.nth(1)).not.toBeInViewport();
    // Where the wheel's scroll came to rest: ten frames without a move.
    const read = await scroller.evaluate(
      (box) =>
        new Promise<number>((resolve) => {
          let top = box.scrollTop;
          let still = 0;
          const frame = () => {
            still = box.scrollTop === top ? still + 1 : 0;
            top = box.scrollTop;
            if (still < 10) requestAnimationFrame(frame);
            else resolve(top);
          };
          requestAnimationFrame(frame);
        }),
    );
    await expect(helpful).toHaveCount(2);
    expect(await scroller.evaluate((box) => box.scrollTop)).toBe(read);
  } finally {
    // AI off again, for the tests that run after this one on the same server.
    await setServerSetting(owner, "ai.enabled", false);
    await admin.dispose();
    await owner.dispose();
    await mock.close();
  }
});
