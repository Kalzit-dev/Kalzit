import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, Route } from "@playwright/test";
import { Api } from "../support/api";
import { auditLayout, type Finding } from "../support/audit";
import { type Language, t } from "../support/i18n";
import { test as base, expect, signIn, signInOwner, type World } from "../support/test";
import { auditTexts } from "../support/text-rules";
import { ALLOWED } from "./allow";
import { ALLOWED_TEXTS, SEEDED_NAMES } from "./allow-texts";
import { ALL_PAGES, type MoreExtras, seedMore } from "./more-pages";
import { type PageResult, SWEEP_DIR, type WalkResult } from "./report";
import {
  closePages,
  consoleFinding,
  fileName,
  PAGE_LIMIT_MS,
  problem,
  settle,
  wantsShot,
  within,
} from "./visit";

/**
 * The sweep's pages as other people and under other answers of the server than a full, quick 200:
 * as a viewer and as an editor, and as the owner while the server's answers are held back, empty,
 * refused (403) or failing (500). Each page has to show something, say what happened and stop
 * waiting. Findings go into the sweep's report, never into a failed test.
 */

const test = base.extend<object, { extras: MoreExtras }>({
  extras: [
    async ({ world }, use) => {
      await use(await seedMore(world));
    },
    { scope: "worker" },
  ],
});

const VIEWPORT = { width: 1280, height: 800 };
/** A failed read is asked again after 1 and 2 seconds (src/api/retry.ts). */
const RETRIES_MS = 3_500;
const HOLD_MS = 1_200;
/** Reads that follow each other fail one after another; what still waits after this hangs. */
const PATIENCE_MS = 10_000;

type Answer = "loading" | "empty" | "refused" | "failing";
const ANSWERS: readonly Answer[] = ["loading", "empty", "refused", "failing"];

/** Said by the failing server; a page that shows it passes on the server's own words. */
const SERVER_WORDS = "sweep probe: relation missing at line 1";

/** What the app needs before any page: who is signed in, the organizations, the texts' branding. */
const FRAME =
  /^\/api\/(?:me(?:\/.*)?|auth\/.*|setup.*|branding.*|version|health|orgs|orgs\/[^/]+)$/;

const ONLY = new RegExp(process.env.KALZIT_SWEEP_PAGES ?? "", "i");

/** The signed-in pages by address, each once: what only a click opens says nothing new here. */
function pagesOf(world: World, extras: MoreExtras): { name: string; path: string }[] {
  const paths = new Map<string, string>();
  for (const page of ALL_PAGES) {
    if (page.signedOut === true || page.prepare !== undefined || !ONLY.test(page.name)) continue;
    const path = page.path(world, extras);
    if (!paths.has(path)) paths.set(path, page.name);
  }
  return [...paths].map(([path, name]) => ({ name, path }));
}

async function answerWith(route: Route, answer: Answer): Promise<void> {
  const request = route.request();
  const { pathname } = new URL(request.url());
  const reads = request.method() === "GET" || /\/query(?:\/stream)?$/.test(pathname);
  if (!reads || FRAME.test(pathname)) return route.fallback();
  if (answer === "refused") {
    const error = { code: "forbidden", message: SERVER_WORDS };
    return route.fulfill({ status: 403, json: { error } });
  }
  if (answer === "failing") {
    const error = { code: "internal", message: SERVER_WORDS };
    return route.fulfill({ status: 500, json: { error } });
  }
  // Held back until the page closes.
  if (answer === "loading") return;
  const response = await route.fetch();
  const type = response.headers()["content-type"] ?? "";
  if (request.method() !== "GET" || !response.ok() || !type.includes("json")) {
    return route.fulfill({ response });
  }
  const body: unknown = await response.json();
  if (Array.isArray(body)) return route.fulfill({ response, json: [] });
  if (typeof body === "object" && body !== null && "items" in body && Array.isArray(body.items)) {
    return route.fulfill({ response, json: { ...body, items: [], nextCursor: null } });
  }
  return route.fulfill({ response });
}

/** What the page shows, as a person would take it in. */
async function readPage(page: Page, language: Language) {
  const main = page.locator("main").first();
  const root = (await main.count()) > 0 ? main : page.locator("body");
  // biome-ignore lint/performance/useDomNodeTextContent: hidden text does not count as shown
  const text = (await root.innerText()).replace(/\s+/g, " ").trim();
  const seen = (selector: string) => root.locator(selector).filter({ visible: true }).count();
  return {
    text,
    heading: (await page.locator("h1").filter({ visible: true }).count()) > 0,
    waiting:
      (await seen('[aria-busy="true"], [role="progressbar"]')) > 0 ||
      text.includes(t("common.loading", {}, language)),
    notice: (await seen('[role="alert"], [role="status"], .empty-state, .notice')) > 0,
  };
}

/** Until the page had its chance: the shell is there, and no read is still tried again. */
async function arrive(page: Page, language: Language, answer: Answer | null): Promise<void> {
  if (answer === "loading") {
    // The navigation's data holds the first frame back for 2 s (src/shell/primeShell.ts).
    const main = page.locator("main").first();
    await main.waitFor({ timeout: PATIENCE_MS }).catch(() => undefined);
  }
  await page.waitForTimeout(answer === "failing" ? RETRIES_MS : HOLD_MS);
  if (answer !== "loading") {
    const text = t("common.loading", {}, language);
    const loading = page.getByText(text).filter({ visible: true }).first();
    await loading.waitFor({ state: "hidden", timeout: PATIENCE_MS }).catch(() => undefined);
  }
  await settle(page);
}

const shown = (kind: string, severity: Finding["severity"], detail: string): Finding => ({
  check: "open",
  severity,
  element: "main",
  label: "",
  kind,
  detail: detail.slice(0, 240),
});

async function look(page: Page, language: Language, answer: Answer | null): Promise<Finding[]> {
  const findings: Finding[] = [];
  const { text, heading, waiting, notice } = await readPage(page, language);
  if (text.length < 3 && !waiting) findings.push(shown("the page is blank", "broken", text));
  // A page may wait for its data before it says its title.
  if (!heading && answer !== "loading")
    findings.push(shown("no visible page heading", "off", text));
  if (waiting && answer !== "loading") {
    findings.push(shown("the page still waits after every answer came", "off", text));
  }
  if (answer === "refused" || answer === "failing") {
    if (text.includes(SERVER_WORDS)) {
      findings.push(shown("the server's own words on the page", "broken", text));
    }
    const said = [t("errors.forbidden", {}, language), t("errors.internal", {}, language)];
    if (!notice && !said.some((message) => text.includes(message))) {
      // Some of these pages lose only what the shell shows beside them.
      findings.push(shown("the page does not say that its data did not come", "polish", text));
    }
  }
  return findings;
}

interface Walk {
  run: string;
  language: Language;
  answer: Answer | null;
}

async function walk(
  page: Page,
  { run, language, answer }: Walk,
  pages: readonly { name: string; path: string }[],
  drain: () => Promise<string[]>,
): Promise<void> {
  const started = Date.now();
  const context = page.context();
  await page.close();
  mkdirSync(join(SWEEP_DIR, "shots", run), { recursive: true });
  mkdirSync(join(SWEEP_DIR, "walks"), { recursive: true });
  const results: PageResult[] = [];
  for (const { name, path } of pages) {
    const from = Date.now();
    const findings: Finding[] = [];
    const shot = `shots/${run}/${fileName(name)}.jpg`;
    const opened = await context.newPage();
    let url = path;
    let shown = false;
    const visit = async () => {
      if (answer !== null) {
        await opened.route(/\/api\//, (route) => answerWith(route, answer).catch(() => undefined));
      }
      await opened.goto(path);
      await arrive(opened, language, answer);
      url = new URL(opened.url()).pathname;
      findings.push(
        ...(await look(opened, language, answer)),
        ...(await auditTexts(opened, name, language, ALLOWED_TEXTS, SEEDED_NAMES)),
        // The rest of the layout is judged with the full page; what breaks is what counts here.
        ...(await auditLayout(opened, name, ALLOWED)).filter((one) => one.severity === "broken"),
      );
      if (wantsShot(findings)) {
        await opened.screenshot({ path: join(SWEEP_DIR, shot), type: "jpeg", quality: 65 });
        shown = true;
      }
    };
    try {
      await within(PAGE_LIMIT_MS, visit());
    } catch (error) {
      findings.push(problem("the page did not open", error));
    }
    await within(10_000, opened.unrouteAll({ behavior: "ignoreErrors" })).catch(() => undefined);
    await closePages(context);
    for (const line of await drain()) {
      // The browser logs the answers the walk gives on purpose; anything else is the page's.
      if (answer !== null && /Failed to load resource/.test(line)) continue;
      findings.push(consoleFinding(line));
    }
    results.push({
      page: name,
      path,
      url,
      ...(shown ? { shot } : {}),
      ms: Date.now() - from,
      findings: findings.map(({ ref: _ref, ...finding }) => finding),
    });
  }
  const result: WalkResult = { run, started, ended: Date.now(), pages: results };
  writeFileSync(join(SWEEP_DIR, "walks", `${run}.json`), JSON.stringify(result));
}

test.describe("roles and answers", () => {
  test.use({ viewport: VIEWPORT });

  for (const role of ["viewer", "editor"] as const) {
    test(`every page as ${role}`, async ({ page, world, extras, consoleGuard }) => {
      const owner = await Api.owner();
      const member = await owner.createMember(`Sweep ${role}`, role).finally(() => owner.dispose());
      await signIn(page, member.email, member.password, "en");
      const pages = pagesOf(world, extras);
      expect(pages.length).toBeGreaterThan(0);
      const drain = () => consoleGuard.drain();
      await walk(page, { run: `role-${role}`, language: "en", answer: null }, pages, drain);
    });
  }

  for (const language of ["en", "de"] as const) {
    test.describe(`answers, ${language}`, () => {
      test.use({ locale: language === "de" ? "de-DE" : "en-US" });
      for (const answer of ANSWERS) {
        test(`every page ${answer}`, async ({ page, world, extras, consoleGuard }) => {
          await signInOwner(page, language);
          const pages = pagesOf(world, extras);
          const drain = () => consoleGuard.drain();
          await walk(page, { run: `${answer}-${language}`, language, answer }, pages, drain);
        });
      }
    });
  }
});
