import type { BrowserContext, Page } from "@playwright/test";
import type { Finding } from "../support/audit";
import { SWEEP_MODE } from "../support/sweep-mode";

/** What the sweep's walks (ui.sweep.ts, answers.sweep.ts) share on a page. */

export const fileName = (name: string) => name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

/** Waits until the page stopped changing for a moment: data arrived, fonts are in. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // WebKit now and then never settles its promise; a page is looked at all the same.
    await Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, 3000))]);
    await new Promise<void>((done) => {
      let timer = setTimeout(finish, 250);
      const limit = setTimeout(finish, 3000);
      const observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(finish, 250);
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      function finish() {
        clearTimeout(timer);
        clearTimeout(limit);
        observer.disconnect();
        done();
      }
    });
  });
}

/** The longest one page may take; a page that hangs costs its own look, not the walk's. */
export const PAGE_LIMIT_MS = 120_000;

/** What `work` answers, or an error after the limit: a hanging page answers no question. */
export async function within<T>(limitMs: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`the page did not answer within ${limitMs / 1000} s`)),
      limitMs,
    );
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Closes every page of the context, and goes on when one of them hangs. */
export async function closePages(context: BrowserContext): Promise<void> {
  for (const page of context.pages()) {
    await within(10_000, page.close()).catch(() => undefined);
  }
}

/** A page that did not open or a check that did not run. */
export const problem = (kind: string, error: unknown): Finding => ({
  check: "open",
  severity: "broken",
  element: "",
  label: "",
  kind,
  detail: (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "",
});

/** A line the page wrote to the console. */
export const consoleFinding = (line: string): Finding => ({
  check: "console",
  severity: "off",
  element: "",
  label: "",
  kind: line.replace(/https?:\/\/[^\s)]+/g, "<url>").slice(0, 160),
  detail: line,
});

/** Every page has its picture in Chromium; the other engines show only where something broke. */
export const wantsShot = (findings: readonly Finding[]) =>
  SWEEP_MODE.browser === "chromium" ||
  findings.some((one) => one.severity === "broken" && one.allowed === undefined);
