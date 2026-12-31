import { expect, signInOwner, test } from "../support/test";
import { board, oddSource, target } from "./panels-support";

let odd = "";
test.beforeAll(async () => {
  odd = await oddSource();
});
test.use({ viewport: { width: 1600, height: 1000 }, sentinels: false });

test("PANELS-8 a time series of very large, close numbers does not freeze the page", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const id = await board([
    { id: "ok", type: "timeseries", targets: [target(odd, "SELECT ts AS time, a FROM waves ORDER BY ts")] },
    { id: "p", type: "timeseries", targets: [target(odd, "SELECT ts AS time, v FROM nanos ORDER BY ts")] },
  ]);
  await signInOwner(page);
  let crashed = false;
  page.on("crash", () => {
    crashed = true;
  });
  await page.goto(`/dashboards/${id}`, { waitUntil: "commit" });
  await page.waitForTimeout(8_000);
  const alive = await Promise.race([
    page.evaluate(() => document.querySelectorAll("article").length).catch(() => -1),
    new Promise<number>((done) => setTimeout(() => done(-2), 15_000)),
  ]);
  expect({ crashed, alive }, "-2: the page did not answer within 15 s").toEqual({
    crashed: false,
    alive: 2,
  });
});

test("PANELS-8c 0.3 and 0.1 + 0.2 in one time series do not freeze the page", async ({ page }) => {
  test.setTimeout(60_000);
  const id = await board([
    { id: "p", type: "timeseries", targets: [target(odd, "SELECT ts AS time, v FROM noise ORDER BY ts")] },
  ]);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`, { waitUntil: "commit" });
  await page.waitForTimeout(8_000);
  const alive = await Promise.race([
    page.evaluate(() => document.querySelectorAll("article").length).catch(() => -1),
    new Promise<number>((done) => setTimeout(() => done(-2), 15_000)),
  ]);
  expect(alive, "-2: the page did not answer within 15 s, -1: it crashed").toBe(1);
});

for (const type of ["xy", "bar"] as const) {
  test(`PANELS-8b very large, close numbers in the ${type} chart do not freeze the page`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const sql =
      type === "xy"
        ? "SELECT rowid AS n, v FROM nanos"
        : "SELECT rowid || '' AS name, v FROM nanos";
    const id = await board([
      { id: "p", type, targets: [target(odd, sql)] },
    ]);
    await signInOwner(page);
    await page.goto(`/dashboards/${id}`, { waitUntil: "commit" });
    await page.waitForTimeout(8_000);
    const alive = await Promise.race([
      page.evaluate(() => document.querySelectorAll("article").length).catch(() => -1),
      new Promise<number>((done) => setTimeout(() => done(-2), 15_000)),
    ]);
    expect(alive, "-2: the page did not answer within 15 s, -1: it crashed").toBe(1);
  });
}

