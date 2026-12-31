import type { Page } from "@playwright/test";
import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { boltTarget, GRAPH_FIXTURE, serviceAddress } from "../support/services";
import { expect, signInOwner, test } from "../support/test";
import { editor, write } from "./data-help";

test.use({ sentinels: false, viewport: { width: 1440, height: 1400 } });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/./));

const mode = (page: Page, form: string) =>
  page
    .getByRole("radiogroup", { name: t("datasources.editor.pattern.mode") })
    .getByRole("radio", { name: form, exact: true });

async function shop(): Promise<string> {
  const owner = await Api.owner();
  const { host, port } = boltTarget(serviceAddress("KALZIT_E2E_NEO4J"));
  const id = await owner.createSource(
    unique("Hunt shop"),
    "neo4j",
    { host, port, user: GRAPH_FIXTURE.neo4jUser },
    { password: GRAPH_FIXTURE.neo4jPassword },
  );
  await owner.dispose();
  return id;
}

test("DATA-23 a count of matches does not stand beside another pattern", async ({ page }) => {
  const id = await shop();
  await signInOwner(page);
  await page.goto(`/explore?source=${id}`);
  await mode(page, t("datasources.editor.pattern.pattern")).check({ force: true });
  const labels = page.getByRole("list", { name: t("graphPatterns.empty.labels") });
  await labels.getByRole("button", { name: /^Customer/ }).click();
  await page.getByRole("button", { name: t("graphPatterns.count.button"), exact: true }).click();
  const counted = page.locator(".pattern__counted");
  await expect(counted).toHaveText(t("graphPatterns.count.done", { count: "5" }));
  // Eight orders, not five.
  await selectOption(page.locator(".pattern__side").getByRole("combobox").first(), "Order");
  await expect(page.locator(".pattern__text")).toContainText("Order");
  await expect(counted, "the count of the customers stands beside the orders").toHaveText("");
});

test("DATA-24 several labels can be typed when the schema cannot be read", async ({ page }) => {
  const owner = await Api.owner();
  const id = await owner.createSource(
    unique("Hunt no schema"),
    "neo4j",
    { host: "127.0.0.1", port: 1, user: "reader" },
    { password: "secret" },
  );
  await owner.dispose();
  await signInOwner(page);
  await page.goto(`/explore?source=${id}`);
  await mode(page, t("datasources.editor.pattern.pattern")).check({ force: true });
  await page
    .locator(".pattern-empty")
    .getByRole("button", { name: t("graphPatterns.bar.addNode"), exact: true })
    .click();
  const type = page
    .locator(".pattern__side")
    .getByRole("textbox", { name: t("graphPatterns.panel.type"), exact: true });
  await type.click();
  await type.pressSequentially("Person", { delay: 40 });
  await expect(type).toHaveValue("Person");
  await type.pressSequentially(", Company", { delay: 40 });
  expect(await type.inputValue(), "the comma between two labels cannot be typed").toMatch(
    /^Person\s*,\s*Company$/,
  );
});

test("DATA-25 text typed while 'Open as pattern' reads the query is kept", async ({ page }) => {
  const id = await shop();
  await signInOwner(page);
  await page.route(/\/patterns\/parse$/, async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue().catch(() => undefined);
  });
  await page.goto(`/explore?source=${id}`);
  await mode(page, "Cypher").check({ force: true });
  await write(page, "MATCH (c:Customer) RETURN c");
  const answered = page.waitForResponse(/\/patterns\/parse$/);
  await page.getByRole("button", { name: t("datasources.editor.pattern.open"), exact: true }).click();
  await write(page, "MATCH (o:Order) WHERE o.total > 100 RETURN o");
  await answered;
  await page.waitForTimeout(1500);
  const kept =
    (await editor(page).count()) > 0 && (await editor(page).innerText()).includes("o.total > 100");
  expect(kept, "the pattern of the old text replaced the text typed since").toBe(true);
});
