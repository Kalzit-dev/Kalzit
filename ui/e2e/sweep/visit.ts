import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page, Request } from "@playwright/test";
import { OUTPUT_DIR } from "../global-setup";
import type { Finding } from "../support/audit";
import { catalogs, type Language } from "../support/i18n";
import { SWEEP_MODE } from "../support/sweep-mode";
import { type PageResult, SWEEP_DIR, type Unseen } from "./report";

/** What the sweep's walks (ui.sweep.ts, answers.sweep.ts) share on a page. */

/** Waits until the page stopped changing for a moment: data arrived, fonts are in. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // A font that never arrives holds no page back.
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
export const PAGE_LIMIT_MS = 60_000;

/** The limit of `within` was reached. */
class TooLate extends Error {}

/** What `work` answers, or an error after the limit: a hanging page answers no question. */
export async function within<T>(limitMs: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new TooLate(`the page did not answer within ${limitMs / 1000} s`)),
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

/** Requests named when a page hangs; more of them say nothing new. */
const MAX_NAMED = 8;
/** How long a hanging page may take to say what it waits for. */
const DESCRIBE_MS = 3_000;

/**
 * Whether a request that got no answer reached the server, from its log (KALZIT_E2E_LOG_LEVEL),
 * and whether the server answers the same address to somebody else meanwhile. Together they tell
 * a server that hangs from a browser that never asked.
 */
async function serverSays(request: Request, askedAt: number): Promise<string> {
  const { pathname, search } = new URL(request.url());
  let arrived = "the server's log is not there";
  try {
    const wanted = ` uri=${pathname}${search} `;
    const lines = readFileSync(join(OUTPUT_DIR, "server.log"), "utf8")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: the colors of the log
      .replace(/\u001b\[[0-9;]*m/g, "")
      .split("\n")
      .filter((line) => line.includes("started processing request"));
    const own = lines.filter((line) => {
      const at = Date.parse(line.split(/\s+/, 1)[0] ?? "");
      return line.includes(wanted) && at >= askedAt - 1_000;
    });
    arrived =
      lines.length === 0
        ? "the server logs no requests"
        : `requests for this address the server has received since, all walks together: ${own.length}`;
  } catch {
    // Said above.
  }
  const from = Date.now();
  const other = await fetch(request.url(), {
    redirect: "manual",
    signal: AbortSignal.timeout(DESCRIBE_MS),
  }).then(
    (answer) => `${answer.status} after ${Date.now() - from} ms`,
    () => "no answer",
  );
  return `${arrived}; asked by another client the server says: ${other}`;
}

const seconds = (from: number) => `${((Date.now() - from) / 1000).toFixed(1)} s`;

interface OpenRequest {
  page: Page | null;
  at: number;
  /** When the answer's headers came; its body may still be under way. */
  answered?: number;
}

/**
 * What a context's pages asked for and got no end of, so a page that hangs can say whether it
 * waits for the server, for the browser or for nothing at all.
 */
export class RequestLog {
  private readonly open = new Map<Request, OpenRequest>();

  constructor(context: BrowserContext) {
    context.on("request", (request) => {
      let page: Page | null = null;
      try {
        page = request.frame().page();
      } catch {
        // A navigation's request has no frame before it is answered; a worker's never has one.
      }
      this.open.set(request, { page, at: Date.now() });
    });
    context.on("response", (response) => {
      const one = this.open.get(response.request());
      if (one !== undefined) one.answered = Date.now();
    });
    context.on("requestfinished", (request) => void this.open.delete(request));
    context.on("requestfailed", (request) => void this.open.delete(request));
  }

  /** The requests without an end, of this page or (`closed`) of pages that are gone. */
  private named(wanted: (one: OpenRequest) => boolean): string {
    const list = [...this.open].filter(([, one]) => wanted(one));
    if (list.length === 0) return "none";
    const names = list.slice(0, MAX_NAMED).map(([request, one]) => {
      const { pathname, search } = new URL(request.url());
      const state = one.answered === undefined ? "no answer" : "answered, body not at its end";
      return `${request.method()} ${pathname}${search.slice(0, 60)} (${request.resourceType()}, ${state}, asked ${seconds(one.at)} ago)`;
    });
    const more = list.length - names.length;
    return `${names.join(", ")}${more > 0 ? `, and ${more} more` : ""}`;
  }

  async describe(page: Page): Promise<string> {
    // Playwright hears no end of a request whose page was closed under it.
    const gone = (one: OpenRequest) => one.page?.isClosed() === true;
    const own = (one: OpenRequest) => one.page === page || one.page === null;
    const document = [...this.open].find(
      ([request, one]) =>
        own(one) && !gone(one) && one.answered === undefined && request.isNavigationRequest(),
    );
    const server =
      document === undefined ? "" : ` (${await serverSays(document[0], document[1].at)})`;
    return `open requests: ${this.named((one) => own(one) && !gone(one))}${server}; open when earlier pages were closed: ${this.named(gone)}`;
  }
}

/** What happened on one page, for the case that it hangs. */
export class PageLog {
  private readonly started = Date.now();
  private readonly events: string[] = [];

  constructor(
    private readonly page: Page,
    private readonly requests: RequestLog,
  ) {
    const note = (what: string) => this.events.push(`${what} after ${seconds(this.started)}`);
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) note(`at ${new URL(frame.url(), "about:blank").pathname}`);
    });
    page.on("domcontentloaded", () => note("document read"));
    page.on("load", () => note("loaded"));
    page.on("crash", () => note("crashed"));
    page.on("close", () => note("closed"));
  }

  /** Whether the browser opened anything here: a document that came, or failed on the way. */
  get began(): boolean {
    return this.events.length > 0;
  }

  /** The page as it stands, when it still draws; answers whether there is a picture. */
  shoot(path: string): Promise<boolean> {
    const taken = this.page.screenshot({ path, type: "jpeg", quality: 60, timeout: DESCRIBE_MS });
    return within(2 * DESCRIBE_MS, taken).then(
      () => true,
      () => false,
    );
  }

  async describe(): Promise<string> {
    const inside = await within(
      DESCRIBE_MS,
      this.page.evaluate(() => {
        const done = new Set(performance.getEntriesByType("resource").map((one) => one.name));
        const parts = document.querySelectorAll<HTMLElement>(
          "script[src], link[rel~='stylesheet'], link[rel='modulepreload'], img[src], iframe[src]",
        );
        const waiting = [...parts].flatMap((part) => {
          const url = part.getAttribute("src") ?? part.getAttribute("href") ?? "";
          const complete =
            part instanceof HTMLImageElement
              ? part.complete
              : done.has(new URL(url, document.baseURI).href);
          return complete ? [] : [`${part.tagName.toLowerCase()} ${url.slice(0, 100)}`];
        });
        const heading = document.querySelector("h1")?.textContent ?? "";
        return `document ${document.readyState}, heading "${heading}", parts without a loaded entry: ${waiting.slice(0, 8).join(", ") || "none"}`;
      }),
    ).catch(() => `the page's scripts did not answer within ${DESCRIBE_MS / 1000} s`);
    const events = this.events.length === 0 ? "nothing happened" : this.events.join(", ");
    return `${events}; ${inside}; ${await this.requests.describe(this.page)}`;
  }
}

const messageOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";

/** A page that did not open or a check that did not run. */
export const problem = (kind: string, error: unknown): Finding => ({
  check: "open",
  severity: "broken",
  element: "",
  label: "",
  kind,
  detail: messageOf(error),
});

/** What was not looked at, for the report's list, which fails the sweep. */
export const unseen = (what: string, reason: unknown): Unseen => ({
  what,
  reason: messageOf(reason),
});

/** The titles the app's pages for "not there", "not allowed" and "did not work" carry. */
const ERROR_TITLES =
  /^errorPage\.(?:updated\.)?title$|(?:^|\.)(?:forbidden|notFound|off|orgUnavailable|stale)\.title$|\.(?:notFound|gone|newForbidden)$|^apps\.unavailable$|^plugins\.details\.missing$|^sharing\.viewer\.unavailable$/;

const errorTitles = (language: Language): ReadonlySet<string> =>
  new Set(
    Object.entries(catalogs[language])
      .filter(([key, text]) => ERROR_TITLES.test(key) && !text.includes("{"))
      .map(([, text]) => text),
  );
const TITLES = { de: errorTitles("de"), en: errorTitles("en") };

/** The error page that stands where the page should be; `undefined` when the page is there. */
export async function errorShown(page: Page, language: Language): Promise<string | undefined> {
  const titles = await page
    .locator("h1, .empty-state__title")
    .filter({ visible: true })
    .allTextContents();
  return titles.map((title) => title.trim()).find((title) => TITLES[language].has(title));
}

/** A page that hung or failed on the way: what it waited for, and what it then showed. */
export async function notOpened(
  error: unknown,
  step: string,
  log: PageLog | undefined,
  { shot, ...known }: Omit<PageResult, "findings" | "unseen" | "shot"> & { shot: string },
): Promise<PageResult> {
  const kind = `the page ${error instanceof TooLate ? "hung" : "failed"} while ${step}`;
  const why = `${messageOf(error)}: ${log === undefined ? "no tab" : await log.describe()}`;
  const taken = await log?.shoot(join(SWEEP_DIR, shot));
  return {
    ...known,
    ...(taken === true ? { shot } : {}),
    findings: [problem(kind, why)],
    unseen: [unseen(kind, why)],
  };
}

/**
 * How often WebKit may lose a page before it counts as not looked at. On Linux it now and then
 * never begins with a document whose request the server answered, also with a bare server without
 * any Kalzit code (docs/quality/ui/glitch-triage-089.md, SW-16), about one view in fifty.
 */
const WEBKIT_LOOKS = 5;

/**
 * Looks at a page, and once more when it hung or did not open: told either way, but only a page
 * that did not open twice was not looked at. `began` says whether the browser began with the
 * page at all; one that WebKit lost before that is looked at a few times more.
 */
export async function lookAgain(
  look: () => Promise<PageResult>,
  hung: (error: unknown) => Promise<PageResult>,
  clear: () => Promise<void>,
  began: () => boolean,
): Promise<PageResult> {
  const once = async (): Promise<{ result: PageResult; opened: boolean }> => {
    try {
      return { result: await look(), opened: true };
    } catch (error) {
      return { result: await hung(error), opened: false };
    }
  };
  const before: Finding[] = [];
  for (let looks = 1; ; looks += 1) {
    const { result, opened } = await once();
    const lost = SWEEP_MODE.browser === "webkit" && !began();
    if (opened || looks >= (lost ? WEBKIT_LOOKS : 2)) {
      result.findings.push(...before);
      return result;
    }
    for (const one of result.findings) {
      before.push({ ...one, severity: "off", kind: `${one.kind}, at first` });
    }
    await clear();
  }
}

/**
 * Signs in on a tab of its own and answers that tab. A walk rests on it, so a sign-in page that
 * WebKit never began with is opened anew like any other; everything else fails the walk.
 */
export async function signedIn(
  context: BrowserContext,
  enter: (page: Page) => Promise<void>,
): Promise<Page> {
  const requests = new RequestLog(context);
  for (let looks = 1; ; looks += 1) {
    const page = await within(PAGE_LIMIT_MS, context.newPage());
    const log = new PageLog(page, requests);
    try {
      await within(PAGE_LIMIT_MS, enter(page));
      return page;
    } catch (error) {
      const lost = SWEEP_MODE.browser === "webkit" && !log.began;
      if (!lost || looks >= WEBKIT_LOOKS) throw error;
      await closePages(context);
    }
  }
}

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
