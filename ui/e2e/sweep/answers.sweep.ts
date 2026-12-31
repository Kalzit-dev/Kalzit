import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page, Route } from "@playwright/test";
import { Api, baseUrl } from "../support/api";
import { auditLayout, type Finding } from "../support/audit";
import { type Language, t } from "../support/i18n";
import type { Retry } from "../support/sweep-seen";
import { test as base, signIn, signInOwner, type World } from "../support/test";
import { auditTexts } from "../support/text-rules";
import { ALLOWED } from "./allow";
import { ALLOWED_TEXTS, SEEDED_NAMES } from "./allow-texts";
import {
  endedRight,
  type FullPage,
  fileName,
  type MoreExtras,
  pagesByAddress,
  seedMore,
} from "./more-pages";
import { type PageResult, SWEEP_DIR, type Unseen, type WalkResult } from "./report";
import {
  closePages,
  consoleFinding,
  lookAgain,
  notOpened,
  PAGE_LIMIT_MS,
  PageLog,
  problem,
  RequestLog,
  settle,
  signedIn,
  unseen,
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
  world: World;
  /** The context a page is opened in: a visitor's, a reader's or the signed-in person's. */
  contextOf: (page: FullPage) => BrowserContext;
  /** The sign-ins that took more than one look. */
  signIns: readonly Retry[];
}

interface Step {
  page: FullPage;
  path: string;
}

async function walk(
  { run, language, answer, world, contextOf, signIns }: Walk,
  pages: readonly Step[],
  drain: () => Promise<string[]>,
): Promise<void> {
  const started = Date.now();
  mkdirSync(join(SWEEP_DIR, "shots", run), { recursive: true });
  mkdirSync(join(SWEEP_DIR, "walks"), { recursive: true });
  const results: PageResult[] = [];
  const logs = new Map<BrowserContext, RequestLog>();
  for (const one of pages) {
    const { path } = one;
    const name = one.page.name;
    const from = Date.now();
    const shot = `shots/${run}/${fileName(name)}.jpg`;
    const context = contextOf(one.page);
    const requests = logs.get(context) ?? new RequestLog(context);
    logs.set(context, requests);
    let step = "a tab was opened";
    let log: PageLog | undefined;
    const visit = async (opened: Page): Promise<PageResult> => {
      const findings: Finding[] = [];
      const notSeen: Unseen[] = [];
      step = "it was prepared";
      await one.page.prepare?.(opened, world);
      if (answer !== null) {
        await opened.route(/\/api\//, (route) => answerWith(route, answer).catch(() => undefined));
      }
      step = "its address was loading";
      await opened.goto(path);
      step = "it came to rest";
      await arrive(opened, language, answer);
      const url = new URL(opened.url()).pathname;
      // Another role may be led elsewhere, but never out of the app.
      const strayed =
        answer === null
          ? url === "/login"
          : !endedRight(name, path, url, { answered: answer === "empty" });
      if (strayed) {
        const kind = "the page led to another address";
        const why = `opened ${path}, ended at ${url}`;
        findings.push(problem(kind, why));
        notSeen.push(unseen(kind, why));
      }
      step = "it was looked at";
      findings.push(
        ...(await look(opened, language, answer)),
        ...(await auditTexts(opened, name, language, ALLOWED_TEXTS, SEEDED_NAMES)),
        // The rest of the layout is judged with the full page; what breaks is what counts here.
        ...(await auditLayout(opened, name, ALLOWED)).filter(
          (found) => found.severity === "broken",
        ),
      );
      const shown = wantsShot(findings);
      if (shown) {
        await opened.screenshot({ path: join(SWEEP_DIR, shot), type: "jpeg", quality: 65 });
      }
      return {
        page: name,
        path,
        url,
        ...(shown ? { shot } : {}),
        ...(notSeen.length === 0 ? {} : { unseen: notSeen }),
        ms: Date.now() - from,
        findings: findings.map(({ ref: _ref, ...finding }) => finding),
      };
    };
    const open = async () => {
      step = "a tab was opened";
      log = undefined;
      const opened = await within(PAGE_LIMIT_MS, context.newPage());
      log = new PageLog(opened, requests);
      return within(PAGE_LIMIT_MS, visit(opened));
    };
    const failed = (error: unknown) =>
      notOpened(error, step, log, { page: name, path, url: path, shot, ms: Date.now() - from });
    const clear = async () => {
      for (const opened of context.pages()) {
        const freed = opened.unrouteAll({ behavior: "ignoreErrors" });
        await within(10_000, freed).catch(() => undefined);
      }
      await closePages(context);
    };
    const result = await lookAgain(open, failed, clear, () => log?.cause ?? "browser");
    await clear();
    for (const line of await drain()) {
      // The browser logs the answers the walk gives on purpose; anything else is the page's.
      if (answer !== null && /Failed to load resource/.test(line)) continue;
      result.findings.push(consoleFinding(line));
    }
    results.push(result);
  }
  const result: WalkResult = { run, started, ended: Date.now(), signIns, pages: results };
  writeFileSync(join(SWEEP_DIR, "walks", `${run}.json`), JSON.stringify(result));
}

test.describe("roles and answers", () => {
  test.use({ viewport: VIEWPORT });

  for (const role of ["viewer", "editor"] as const) {
    test(`every page as ${role}`, async ({ context, world, extras, consoleGuard }) => {
      const owner = await Api.owner();
      const member = await owner.createMember(`Sweep ${role}`, role).finally(() => owner.dispose());
      const signIns: Retry[] = [];
      const first = await signedIn(context, signIns, (tab) =>
        signIn(tab, member.email, member.password, "en"),
      );
      await first.close();
      // What a visitor opens is no different for a member.
      const pages = pagesByAddress(world, extras).filter((one) => one.page.signedOut !== true);
      const run: Walk = {
        run: `role-${role}`,
        language: "en",
        answer: null,
        world,
        contextOf: () => context,
        signIns,
      };
      await walk(run, pages, () => consoleGuard.drain());
    });
  }

  for (const language of ["en", "de"] as const) {
    test.describe(`answers, ${language}`, () => {
      const locale = language === "de" ? "de-DE" : "en-US";
      test.use({ locale });
      for (const answer of ANSWERS) {
        test(`every page ${answer}`, async ({
          context,
          browser,
          world,
          extras,
          consoleGuard,
          glitches,
        }) => {
          const other = async () => {
            const made = await browser.newContext({
              baseURL: baseUrl(),
              locale,
              viewport: VIEWPORT,
              reducedMotion: "reduce",
            });
            await consoleGuard.watch(made);
            await glitches.watch(made);
            return made;
          };
          const signIns: Retry[] = [];
          const own = await signedIn(context, signIns, (tab) => signInOwner(tab, language));
          await own.close();
          const visitor = await other();
          const reader = await other();
          const { email, password } = extras.readers[language];
          const first = await signedIn(reader, signIns, (tab) =>
            signIn(tab, email, password, language),
          );
          await first.close();
          const contextOf = (one: FullPage) =>
            one.signedOut === true ? visitor : one.as === "reader" ? reader : context;
          const run: Walk = {
            run: `${answer}-${language}`,
            language,
            answer,
            world,
            contextOf,
            signIns,
          };
          await walk(run, pagesByAddress(world, extras), () => consoleGuard.drain());
          await visitor.close();
          await reader.close();
        });
      }
    });
  }
});
