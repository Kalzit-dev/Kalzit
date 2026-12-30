import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
import type { FullPage, MoreExtras } from "../sweep/more-pages";
import { baseUrl, OWNER } from "./api";
import { fixGuardClock } from "./guard-clock";
import type { Known, Seen } from "./layout-rules";
import { readRouteSeed } from "./routeSeed";
import { REPORTING, SWEEP_MODE } from "./sweep-mode";
import { expect, signIn } from "./test";

/**
 * What the geometric guards (focus-rings.spec.ts, frames.spec.ts) share: opening a page of the
 * sweep's list (sweep/pages.ts, held against the router) with the records the setup project made
 * (support/routeSeed.ts), and their lists of known violations.
 */

/** A list of known violations next to the spec (`<name>.known.json`). */
export function readKnown(file: string): Known[] {
  return JSON.parse(readFileSync(join(import.meta.dirname, "..", file), "utf8")) as Known[];
}

/**
 * Signs in as the guard server's owner, in the language of the run: English, or the one the UI
 * sweep asks for (support/sweep-mode.ts; the guard seed gives the owner that language).
 */
export function signInGuard(page: Page): Promise<void> {
  return signIn(page, OWNER.email, OWNER.password, SWEEP_MODE.language);
}

/** Something a guard should have opened and did not, with the reason. */
export interface NotOpened {
  page: string;
  width: number;
  /** The state's or the trigger's name. */
  what: string;
  reason: string;
  /** Nobody could open it: it is switched off, or the page's own dialog lies over it. */
  blocked?: boolean;
}

/** What a guard found on one page, for `guardVerdict`. */
export interface GuardResult {
  /** The guard ("frames", "glitch-rules") and what tells its tests of one page apart. */
  guard: string;
  run: string;
  page: string;
  widths: readonly number[];
  unexpected: readonly Seen[];
  fixed: readonly Known[];
  message: string;
  notOpened?: readonly NotOpened[];
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/**
 * Judges a guard's page: anything new, or known and gone, fails the test. In the UI sweep
 * (support/sweep-mode.ts) it is written down instead; known entries that are gone count there
 * for the English pages in Chromium only, which the lists hold.
 */
export function guardVerdict(result: GuardResult): void {
  if (!REPORTING) {
    expect(result.unexpected.length + result.fixed.length, result.message).toBe(0);
    return;
  }
  const dir = join(SWEEP_MODE.reportDir, "guards");
  mkdirSync(dir, { recursive: true });
  const { message: _message, ...kept } = result;
  // The languages run apart and their files meet in one folder.
  const name = slug(`${result.guard} ${SWEEP_MODE.language} ${result.page} ${result.run}`);
  writeFileSync(
    join(dir, `${name}.json`),
    JSON.stringify({
      ...kept,
      language: SWEEP_MODE.language,
      fixed: SWEEP_MODE.language === "en" && SWEEP_MODE.browser === "chromium" ? result.fixed : [],
      notOpened: result.notOpened ?? [],
    }),
  );
}

interface Kept {
  local: [string, string][];
  session: [string, string][];
}

/** Runs in the page. */
const readStorage = (): Kept => ({
  local: Object.entries(localStorage),
  session: Object.entries(sessionStorage),
});

/** Runs in the page. */
function writeStorage(kept: Kept): void {
  localStorage.clear();
  sessionStorage.clear();
  for (const [name, value] of kept.local) localStorage.setItem(name, value);
  for (const [name, value] of kept.session) sessionStorage.setItem(name, value);
}

/**
 * Opens a sweep page at the given width (and height, 900 px unless given), signed in as the owner
 * (`signInGuard`), or in a context of its own for the pages before sign-in, made with `context`
 * (the phone context of the test's own page). Returns the page and a function that closes what
 * it opened, and one that opens the page anew.
 */
export async function openSweepPage(
  page: Page,
  browser: Browser,
  one: FullPage,
  width: number,
  options: { height?: number; context?: BrowserContextOptions } = {},
): Promise<{ opened: Page; close: () => Promise<void>; again: () => Promise<void> }> {
  const { world, extras: seeded } = readRouteSeed();
  // The pages that need more than every seed has are opened in the sweep alone, which seeds it.
  const extras = seeded as MoreExtras;
  const height = options.height ?? 900;
  let opened = page;
  let close = async () => {};
  if (one.signedOut === true) {
    const context = await browser.newContext({
      ...options.context,
      baseURL: baseUrl(),
      locale: SWEEP_MODE.locale,
      reducedMotion: "reduce",
      viewport: { width, height },
    });
    await fixGuardClock(context);
    opened = await context.newPage();
    close = () => context.close();
  } else {
    await page.setViewportSize({ width, height });
    if (one.as === "reader") {
      const { email, password } = extras.readers[SWEEP_MODE.language];
      await signIn(page, email, password, SWEEP_MODE.language);
    } else {
      await signInGuard(page);
    }
  }
  await one.prepare?.(opened, world);
  const open = async () => {
    await opened.goto(one.path(world, extras));
    await one.ready(opened, world, SWEEP_MODE.language);
  };
  // What a page keeps in the browser (a folded sidebar or section, a draft) is no part of the
  // page opened anew. Put back on a plain answer, where no app writes it again as it leaves.
  const kept = REPORTING ? await opened.evaluate(readStorage).catch(() => null) : null;
  const again = async () => {
    await opened.goto("/healthz");
    await opened.evaluate(writeStorage, kept ?? { local: [], session: [] });
    await open();
  };
  await open();
  return { opened, close, again };
}

export const SETTLE_NETWORK_MS = 2_000;

/**
 * Waits for a quiet network, but not for long: a page that polls or streams never goes quiet, and
 * now and then neither does one opened while the page before it was still sending requests (the
 * browser then reports no end for one of them, so it counts as running for good). The checks call
 * this many times per page; what has to be on the page is asserted before.
 */
export async function quietNetwork(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: SETTLE_NETWORK_MS }).catch(() => {});
}

/** Lazy parts and fonts in, two frames drawn. */
export async function settle(page: Page): Promise<void> {
  await quietNetwork(page);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}
