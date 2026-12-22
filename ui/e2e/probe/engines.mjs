// Temporary: SW-3 and SW-16 without Kalzit. node engines.mjs <webkit|chromium|firefox> <views>
import { mkdirSync } from "node:fs";
import playwright from "@playwright/test";
import { bareServer } from "./bare.mjs";

const [engine, views] = [process.argv[2], Number(process.argv[3])];
const server = await bareServer();
const browser = await playwright[engine].launch();
mkdirSync("probe-shots", { recursive: true });
console.log(`${engine} ${browser.version()} on ${process.platform}`);

for (const query of ["ancestors=none", "ancestors=self", "ancestors=none&kind=url"]) {
  const page = await browser.newPage();
  page.on("console", (m) => console.log("  console:", m.text().slice(0, 200)));
  await page.goto(`${server.url}/pdf?${query}`);
  await page.waitForFunction(() => window.__done === true, null, { timeout: 20_000 });
  console.log(`PDF ${query}`);
  for (const one of await page.evaluate(() => window.__note)) console.log("  ", JSON.stringify(one));
  await page.screenshot({ path: `probe-shots/${engine}-${process.platform}-${query.replace(/\W/g, "-")}.png` });
  await page.close();
}

let count = 0;
let hung = 0;
const walk = async (worker) => {
  const context = await browser.newContext();
  while (count < views) {
    const n = ++count;
    const page = await context.newPage();
    const path = `/view/${worker}/${n}`;
    try {
      await page.goto(server.url + path, { timeout: 20_000 });
      await page.waitForFunction(() => document.querySelector("h1").textContent === "ready", null, { timeout: 5_000 });
      await page.waitForTimeout(n % 3 === 0 ? 0 : 200);
    } catch (error) {
      hung += 1;
      console.log(`view ${n}: ${error.message.split("\n")[0]}; arrived at the server ${server.arrived.get(path) ?? 0} times`);
    }
    await page.close();
  }
  await context.close();
};
const from = Date.now();
await Promise.all([1, 2, 3, 4].map(walk));
console.log(`BARE ${engine} ${process.platform}: ${hung} of ${count} views hung, ${((Date.now() - from) / 1000).toFixed(0)} s`);
await browser.close();
server.close();
process.exit(0);
