import type { Browser, BrowserContext, Page } from "@playwright/test";
import { baseUrl } from "../support/api";
import { conditions, installProbe, keep, measure, PHONE, type Sample } from "./probe";
import { stateFile } from "./seed";

/** A fresh browser profile (nothing cached) signed in as the owner, with the probe in its page. */
export async function open(
  browser: Browser,
  path: string,
  options: { signedOut?: boolean; before?: (context: BrowserContext) => Promise<void> } = {},
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: baseUrl(),
    viewport: PHONE ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: PHONE,
    isMobile: PHONE,
    locale: "en-US",
    timezoneId: "UTC",
    ...(options.signedOut === true ? {} : { storageState: stateFile() }),
  });
  context.setDefaultTimeout(8_000);
  await options.before?.(context);
  const page = await context.newPage();
  await page.addInitScript(installProbe);
  await conditions(page);
  await page.goto(path);
  await rest(page);
  return page;
}

/** Waits until nothing on the page changes and nothing is on its way. */
export async function rest(page: Page): Promise<void> {
  await measure(page, "rest", { elements: 5 }, async () => undefined, {
    event: "load",
    quiet: 500,
    limit: 12_000,
  });
}

/** Elements of the main area at rest. */
export function elements(page: Page): Promise<number> {
  return page.evaluate(
    () => document.getElementById("main")?.getElementsByTagName("*").length ?? 0,
  );
}

/** Only the steps whose name matches `SNAPPY_ONLY` (a regular expression) run; all without it. */
const ONLY = new RegExp(process.env.SNAPPY_ONLY ?? "", "i");

/** A step that may fail without ending the run: the report lists what was not measured. */
export async function attempt(
  part: string,
  name: string,
  run: () => Promise<unknown>,
): Promise<void> {
  if (!ONLY.test(name)) return;
  try {
    await run();
  } catch (error) {
    const why = String(error).split("\n").slice(0, 4).join(" ").slice(0, 400);
    process.stdout.write(`snappy: NOT MEASURED ${name}: ${why}\n`);
    keep(part, { name, failed: why });
  }
}

/** Keeps a sample and says it in the log. */
export function took(part: string, sample: Sample): Sample {
  keep(part, sample);
  const ms = (value: number | null) => (value === null ? "-" : value.toFixed(0));
  process.stdout.write(
    `snappy: ${sample.name} [${sample.variant}] first ${ms(sample.first)} ready ${ms(sample.ready)} settled ${ms(sample.settled)} inp ${sample.inp} longest ${ms(sample.longest)} series ${sample.series}\n`,
  );
  return sample;
}

/**
 * The first load of an address in a fresh browser, from the start of its navigation until the page
 * is at rest.
 */
export async function load(browser: Browser, name: string, path: string, signedOut: boolean) {
  const context = await browser.newContext({
    baseURL: baseUrl(),
    viewport: PHONE ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    ...(signedOut ? {} : { storageState: stateFile() }),
  });
  const page = await context.newPage();
  await page.addInitScript(installProbe);
  await page.addInitScript(() => {
    const own = window as unknown as {
      __snap: { arm: (want: object, event: string, quiet: number, limit: number) => void };
    };
    own.__snap.arm({ css: "h1" }, "load", 500, 20_000);
  });
  await conditions(page);
  await page.goto(path);
  const sample = await page.evaluate(
    () =>
      (window as unknown as { __snap: { done: Promise<Omit<Sample, "name" | "variant">> } }).__snap
        .done,
  );
  await context.close();
  return { name, variant: "cold", ...sample };
}
