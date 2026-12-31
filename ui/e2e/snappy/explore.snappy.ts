import { test } from "@playwright/test";
import { OWNER, SQL } from "../support/api";
import { t } from "../support/i18n";
import { fillQuery } from "../support/ui";
import { keep, measure } from "./probe";
import { ROWS, readSeed } from "./seed";
import { attempt, open, rest, took } from "./stage";

const PART = "explore";

test("running a query in Explore", async ({ browser }) => {
  const seed = readSeed();
  for (let fresh = 0; fresh < 5; fresh++) {
    await attempt(PART, "Explore", async () => {
      const page = await open(browser, `/explore?source=${seed.world.sourceId}`);
      const run = page
        .getByRole("button", { name: t("explore.run") })
        .filter({ visible: true })
        .first();
      await fillQuery(page, SQL.series);
      await rest(page);
      for (let round = 0; round < 4; round++) {
        const variant = round === 0 ? "first" : "again";
        took(
          PART,
          await measure(
            page,
            "Run a query in Explore (chart)",
            { css: "#main .ts__plot" },
            () => run.click(),
            { variant },
          ),
        );
      }
      await fillQuery(page, ROWS);
      await rest(page);
      for (let round = 0; round < 3; round++) {
        took(
          PART,
          await measure(
            page,
            "Run a query in Explore (10,000 rows)",
            { css: "#main .ts__plot, #main table" },
            () => run.click(),
            { variant: round === 0 ? "first" : "again" },
          ),
        );
      }
      await page.locator("#main .cm-content").first().click();
      await page.keyboard.press("ControlOrMeta+End");
      for (const key of " -- a remark") {
        const sample = await measure(
          page,
          "A key in Explore's editor, 10,000 rows shown",
          {},
          () => page.keyboard.type(key),
          { event: "keydown", quiet: 60, limit: 400 },
        );
        keep(PART, { ...sample, requests: [], busy: [] });
      }
      await page.context().close();
    });
  }
});

test("asking", async ({ browser }) => {
  test.skip(!readSeed().ai, "AI could not be turned on");
  for (let fresh = 0; fresh < 5; fresh++) {
    await attempt(PART, "Ask", async () => {
      const page = await open(browser, "/ask");
      const field = page.getByLabel(t("ai.chat.question"));
      await field.click();
      for (const key of "How many regions are there") {
        const sample = await measure(
          page,
          "A key in the question",
          {},
          () => page.keyboard.type(key),
          { event: "keydown", quiet: 40, limit: 300 },
        );
        keep(PART, { ...sample, requests: [], busy: [] });
      }
      const send = page.getByRole("button", { name: t("ai.chat.send"), exact: true });
      took(
        PART,
        await measure(
          page,
          "Send a question (first words of the answer)",
          { css: ".ask__thread" },
          () => send.click(),
          { variant: "first", quiet: 1_000 },
        ),
      );
      await page.context().close();
    });
  }
});

test("signing in", async ({ browser }) => {
  for (let fresh = 0; fresh < 8; fresh++) {
    await attempt(PART, "Sign in", async () => {
      const page = await open(browser, "/login", { signedOut: true });
      await page.getByLabel(t("access.login.email")).fill(OWNER.email);
      await page.getByLabel(t("access.login.password"), { exact: true }).fill(OWNER.password);
      took(
        PART,
        await measure(
          page,
          "Sign in until Start stands",
          { path: "/", css: ".start", elements: 60 },
          () => page.getByRole("button", { name: t("access.login.submit"), exact: true }).click(),
          { variant: "first", quiet: 600 },
        ),
      );
      await page.context().close();
    });
  }
});
