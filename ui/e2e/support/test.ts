import { join } from "node:path";
import {
  type BrowserContext,
  type BrowserContextOptions,
  test as base,
  type ConsoleMessage,
  expect,
  type Page,
  type Response,
} from "@playwright/test";
import { Api, baseUrl, fixturesDir, OWNER, OWNER_DE, regionDashboard, unique } from "./api";
import { GATING, KNOWN_GLITCHES } from "./glitch-policy";
import {
  type Allowance,
  applyAllowances,
  type Category,
  checkAllowance,
  findGlitches,
  type Glitch,
  gatingFailures,
  type Probe,
  probeScript,
  type Request,
} from "./glitches";
import { guardSeedWorld, pointAtGuardServer } from "./guard-server";
import { t } from "./i18n";
import { reportResizeLoops } from "./resizeLoops";
import { REPORTING } from "./sweep-mode";

interface Observed {
  text: string;
  url: string;
}

/**
 * Console output every page may show: signed out, the sign-in page asks `GET /api/me`, which
 * answers 401; browsers log that as a failed resource however the app handles it (ui/README.md,
 * "Expected browser console entry").
 */
const ALWAYS_ALLOWED: readonly ((message: Observed) => boolean)[] = [
  (m) => /status of 401/.test(m.text) && m.url.endsWith("/api/me"),
];

/**
 * The CSP notice for a refused inline style. CodeMirror writes its styles into a `<style>`
 * element, which `style-src 'self'` refuses; the UI mirrors it into a constructed style sheet
 * (editorStyles.ts), and the browser reports the refused element (again whenever CodeMirror
 * adds rules to it). WebKit's inspector, through which Playwright drives WebKit, adds a
 * `body {}` style of its own and reports refused sheets of its own when a page loads, also with
 * the app's scripts blocked. A notice passes only while no other `<style>` was ever added to the
 * document, and only up to a budget (per permitted style write, plus WebKit's own at load), so
 * an inline style the policy hides fails the test however the browser words its report.
 */
const STYLE_NOTICE = /inline style|style-src|Refused to apply a stylesheet/i;
/** WebKit reports one refused sheet up to three times as the page's style sheets load. */
const NOTICES_PER_STYLE_WRITE = 3;
/** Notices WebKit's inspector causes in every loaded document, seen as up to three. */
const WEBKIT_NOTICES_PER_DOCUMENT = 3;

/**
 * Runs in every document before its scripts: counts the `<style>` writes that may cause a
 * notice (CodeMirror's element, the WebKit inspector's `body {}`) and records any other.
 */
function recordStyleWrites(): void {
  const log = {
    doc: Math.random().toString(36).slice(2),
    /** Set on the copy a document makes as it goes: it holds every write the document made. */
    final: false,
    /** Set on a copy the next document forwards from the tab's session storage. */
    stored: false,
    permitted: 0,
    foreign: [] as string[],
    refusedAttributes: [] as string[],
  };
  (window as unknown as { __kalzitStyles: typeof log }).__kalzitStyles = log;
  // Serialized into the page, so the binding's name is spelled out (STYLE_REPORT).
  const send = (window as unknown as { __kalzitStyleReport?: (copy: typeof log) => Promise<void> })
    .__kalzitStyleReport;
  const top = window === window.top;
  const prefix = "__kalzitStyles:";
  // Copies of the top document's log for the guard, which still has them once the page has
  // gone on to another document (a notice is checked a moment after it was reported). A binding
  // call can be lost with its document (Playwright drops one whose document is gone by the time
  // it handles it), so each copy is also written to the tab's session storage, synchronously,
  // and the tab's next document forwards it.
  const report = () => {
    if (!top) {
      return;
    }
    const copy = {
      ...log,
      foreign: [...log.foreign],
      refusedAttributes: [...log.refusedAttributes],
    };
    try {
      sessionStorage.setItem(prefix + log.doc, JSON.stringify(copy));
    } catch {
      // No session storage (an opaque origin): the guard has only the binding's copies.
    }
    send?.(copy).catch(() => {});
  };
  // The logs of the tab's earlier documents, before this document's own first copy.
  if (top && send !== undefined) {
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith(prefix)) {
          const stored = JSON.parse(sessionStorage.getItem(key) ?? "null");
          sessionStorage.removeItem(key);
          if (stored !== null) {
            send({ ...stored, stored: true }).catch(() => {});
          }
        }
      }
    } catch {
      // As above.
    }
  }
  report();
  // A style attribute the policy refused keeps its text but applies no declaration. Writes
  // through the CSSOM (element.style, as React does) are allowed and always apply.
  // CodeMirror writes that way too, so the editor needs no exemption: a refused attribute inside
  // it is markup the browser's own editing inserted (editorInput.ts), dropped like any other.
  const checkAttribute = (element: Element) => {
    const text = element.getAttribute("style")?.trim() ?? "";
    const applied = (element as HTMLElement).style?.length ?? 0;
    if (text !== "" && applied === 0) {
      log.refusedAttributes.push(`<${element.tagName.toLowerCase()} style="${text.slice(0, 60)}">`);
    }
  };
  const classify = (style: HTMLStyleElement) => {
    const text = (style.textContent ?? "").trim();
    if (text.includes(".cm-") || text === "body {}") {
      log.permitted += 1;
    } else if (text !== "") {
      log.foreign.push(text.slice(0, 80));
    }
  };
  const size = () => log.permitted + log.foreign.length + log.refusedAttributes.length;
  const record = (records: MutationRecord[]) => {
    const before = size();
    for (const record of records) {
      if (record.type === "attributes") {
        checkAttribute(record.target as Element);
        continue;
      }
      // New text in a style element: the element itself, or a text node inside it.
      const owner = record.target instanceof Text ? record.target.parentElement : record.target;
      if (owner instanceof HTMLStyleElement) {
        classify(owner);
        continue;
      }
      for (const node of record.addedNodes) {
        if (node instanceof HTMLStyleElement) {
          classify(node);
        }
        // Markup inserted with style attributes (innerHTML) brings no attribute record.
        if (node instanceof Element) {
          for (const styled of [node, ...node.querySelectorAll("[style]")]) {
            if (styled.hasAttribute("style")) {
              checkAttribute(styled);
            }
          }
        }
      }
    }
    if (size() !== before) {
      report();
    }
  };
  const observer = new MutationObserver(record);
  observer.observe(document, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["style"],
  });
  // The final copy as the document goes (a navigation, a reload, the page closing), with the
  // writes the observer has not handled yet.
  window.addEventListener("pagehide", () => {
    record(observer.takeRecords());
    log.final = true;
    report();
  });
}

interface StyleLog {
  doc: string;
  final: boolean;
  stored: boolean;
  permitted: number;
  foreign: string[];
  refusedAttributes: string[];
}

/** The binding through which every top document sends copies of its log (recordStyleWrites). */
const STYLE_REPORT = "__kalzitStyleReport";

/**
 * How long a notice from a document the page has left waits for that document's final copy. The
 * next document forwards it as it starts, so it normally arrives within milliseconds.
 */
const LAST_COPY_TIMEOUT_MS = 10_000;

function logSize(log: StyleLog): number {
  return log.permitted + log.foreign.length + log.refusedAttributes.length;
}

function styleLog(page: Page): Promise<StyleLog | null> {
  return page
    .evaluate(() => (window as unknown as { __kalzitStyles?: StyleLog }).__kalzitStyles ?? null)
    .catch(() => null);
}

export interface ConsoleGuard {
  /**
   * Declares console output this test expects, such as a failed request it provokes. The pattern
   * sees the message and the address it came from, as in "error: Failed to load ... <url>".
   */
  allow(pattern: RegExp): void;
  /** Watches a context the test opens itself too (`pageAs` does this for its own). */
  watch(context: BrowserContext): Promise<void>;
  /** What the test allowed so far; contexts the test opens itself share it. */
  readonly allowed: readonly RegExp[];
  /**
   * For probes of the guard itself: waits for the checks under way and hands over what the guard
   * found in the test's browser context so far, as the lines it would fail with. Those no longer
   * fail the test, so the probe has to assert them.
   */
  drain(): Promise<string[]>;
  /**
   * For probes of the guard itself: how many style notices the guard has checked so far, passed
   * or not, so a probe can wait for the browser's report instead of a fixed time.
   */
  styleNotices(): number;
}

function observe(message: ConsoleMessage): Observed {
  return { text: `${message.type()}: ${message.text()}`, url: message.location().url };
}

/**
 * Watches every page of a context for console warnings and errors and for uncaught exceptions.
 * Anything not allowed fails the test at its end, so a broken page cannot pass by looking right.
 */
class Guard {
  private readonly seen: Observed[] = [];
  private readonly checks: Promise<void>[] = [];
  /** Style notices so far, per document. */
  private readonly notices = new Map<string, number>();
  /** The last copy each top document sent of its log, and each page's current document. */
  private readonly reported = new Map<string, StyleLog>();
  private readonly current = new Map<Page, string>();
  /** The copies the tab's next documents forwarded from session storage, per document. */
  private readonly stored = new Map<string, StyleLog>();
  /** Checks waiting for a document's final copy, per document. */
  private readonly waiting = new Map<string, (() => void)[]>();
  /** Style notices checked so far (passed or not), for probes that wait for one. */
  private checkedNotices = 0;
  private baseline = 0;

  constructor(private readonly allowed: readonly RegExp[]) {}

  async watch(context: BrowserContext): Promise<void> {
    await context.exposeBinding(STYLE_REPORT, ({ page }, log: StyleLog) => {
      if (log.stored) {
        // Only a final copy counts: every copy goes to session storage, so a stored one is final
        // only when the document's pagehide write succeeded, and a popup starts with a copy of its
        // opener's session storage, whose live document has made no final copy yet. Between two
        // final copies the bigger one wins (logs only grow).
        const known = this.stored.get(log.doc);
        if (log.final && (known === undefined || logSize(log) >= logSize(known))) {
          this.stored.set(log.doc, log);
        }
      } else {
        this.reported.set(log.doc, log);
        if (page !== null) {
          this.current.set(page, log.doc);
        }
      }
      if (this.finalCopy(log.doc) !== null) {
        for (const wake of this.waiting.get(log.doc) ?? []) {
          wake();
        }
        this.waiting.delete(log.doc);
      }
    });
    await context.addInitScript(recordStyleWrites);
    await context.addInitScript(reportResizeLoops);
    if (context.browser()?.browserType().name() === "webkit") {
      this.baseline = WEBKIT_NOTICES_PER_DOCUMENT;
    }
    context.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") {
        this.consider(observe(message), message.page());
      }
    });
    context.on("weberror", (error) => {
      const url = error.page()?.url() ?? "";
      this.consider({ text: `uncaught: ${error.error().message}`, url }, null);
    });
  }

  private consider(observed: Observed, page: Page | null): void {
    if (
      ALWAYS_ALLOWED.some((ok) => ok(observed)) ||
      this.allowed.some((p) => p.test(`${observed.text} ${observed.url}`))
    ) {
      return;
    }
    if (page === null || !STYLE_NOTICE.test(observed.text)) {
      this.seen.push(observed);
      return;
    }
    // The log is read a moment later, once the writes that caused the notice are recorded (the
    // observer runs after the write the browser refused). The reporting document is the one that
    // sent the last copy before the notice arrived (a notice's location is the script that wrote
    // the style, not its document). If the page has gone on to another document by then (a
    // navigation right after the editor wrote its styles), that document's final copy stands in
    // for it: the one it made as it went, which holds every write it made. The next document
    // forwards it from session storage, so it arrives even when the binding call made as the
    // document went is lost. An earlier copy is no proof: it may miss the write, and a missed
    // write can pass within the notice budget (WebKit's own notices, CodeMirror's writes).
    // Without a final copy the notice fails as unreadable.
    const doc = this.current.get(page);
    this.checks.push(
      styleLog(page)
        .then((read) => (doc === undefined || read?.doc === doc ? read : this.lastCopy(doc)))
        .then((log) => {
          this.checkedNotices += 1;
          const problem = this.styleProblem(log);
          if (problem !== null) {
            this.seen.push({ ...observed, text: `${observed.text} [${problem}]` });
          }
        }),
    );
  }

  /** A document's final copy: the one the next document forwarded, else the one it sent. */
  private finalCopy(doc: string): StyleLog | null {
    const stored = this.stored.get(doc);
    if (stored?.final === true) {
      return stored;
    }
    const sent = this.reported.get(doc);
    return sent?.final === true ? sent : null;
  }

  /** The final copy once it arrived; null when none came within `LAST_COPY_TIMEOUT_MS`. */
  private lastCopy(doc: string): Promise<StyleLog | null> {
    if (this.finalCopy(doc) !== null) {
      return Promise.resolve(this.finalCopy(doc));
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(this.finalCopy(doc)), LAST_COPY_TIMEOUT_MS);
      const wakers = this.waiting.get(doc) ?? [];
      wakers.push(() => {
        clearTimeout(timer);
        resolve(this.finalCopy(doc));
      });
      this.waiting.set(doc, wakers);
    });
  }

  /** Style notices checked so far, passed or not. */
  styleNotices(): number {
    return this.checkedNotices;
  }

  private styleProblem(log: StyleLog | null): string | null {
    if (log === null) {
      return "the page's style writes could not be read";
    }
    // A refused style attribute fails whatever the budget: nothing in the app may write one.
    if (log.refusedAttributes.length > 0) {
      return `refused style attribute: ${log.refusedAttributes.join(" | ")}`;
    }
    if (log.foreign.length > 0) {
      return `inline style that is not CodeMirror's: ${log.foreign.join(" | ")}`;
    }
    const count = (this.notices.get(log.doc) ?? 0) + 1;
    this.notices.set(log.doc, count);
    const budget = this.baseline + NOTICES_PER_STYLE_WRITE * log.permitted;
    return count > budget ? `style notice ${count}, expected at most ${budget}` : null;
  }

  async drain(): Promise<string[]> {
    await Promise.all(this.checks);
    return this.seen.splice(0).map((m) => `${m.text} (${m.url})`);
  }

  async finish(): Promise<void> {
    await Promise.all(this.checks);
    if (this.seen.length > 0) {
      const lines = this.seen.map((m) => `${m.text} (${m.url})`);
      throw new Error(`Unexpected browser console output:\n${lines.join("\n")}`);
    }
  }
}

/** The binding through which the probe in every document sends its records (glitches.ts). */
const GLITCH_BINDING = "__kalzitGlitch";
/** The attachment that carries a test's findings to the report (glitch-reporter.ts). */
export const GLITCH_ATTACHMENT = "glitches";
/** The attachment with what the page logged, in the UI sweep (support/sweep-mode.ts). */
export const CONSOLE_ATTACHMENT = "console-output";
/** The attachment naming the menus, dialogs and states a glitch walk did not open. */
export const NOT_OPENED_ATTACHMENT = "not-opened";
/**
 * `KALZIT_E2E_SENTINELS=off` turns the sentinels off, to measure what they cost; a project turns
 * them off with `use: { sentinels: false }` (the timing budgets, whose numbers the probe would
 * change).
 */
const SENTINELS_ON = process.env.KALZIT_E2E_SENTINELS !== "off";
/** How long reading a page's records at the end may take; a page that hangs gives none. */
const COLLECT_TIMEOUT_MS = 2_000;

export interface Glitches {
  /**
   * Declares a finding this test causes on purpose, such as an error toast it provokes or a save
   * it sends twice to test a conflict. The pattern sees the finding's key and detail. A reason is
   * required, a pattern that matches any finding is refused, and a declaration that matches
   * nothing shows in the report.
   */
  allow(category: Category, pattern: RegExp, reason: string): void;
  /** Watches a context the test opens itself (`pageAs` does this for its own). */
  watch(context: BrowserContext): Promise<void>;
}

/** Watches the contexts of one test for glitches (glitches.ts) and judges them at its end. */
export class Sentinel {
  constructor(private readonly on: boolean) {}

  private readonly probes = new Map<string, Probe>();
  private readonly requests: Request[] = [];
  private readonly contexts: BrowserContext[] = [];
  /** Each page's number, and how many documents it has loaded. */
  private readonly pageIds = new Map<Page, number>();
  private readonly documents = new Map<Page, number>();

  async watch(context: BrowserContext): Promise<void> {
    if (!this.on) {
      return;
    }
    this.contexts.push(context);
    await context.exposeBinding(GLITCH_BINDING, (_source, record: Probe) => this.keep(record));
    await context.addInitScript({ content: probeScript(GLITCH_BINDING) });
    // Requests count as one action's only within one document of one page: two pages, or a
    // reload, may send the same request on their own. A new document is a navigation request of
    // the page's main frame; a route change inside the app (history API) sends none and stays in
    // the same document, and so does a frame inside the page.
    context.on("response", (response) => this.missingFile(response));
    context.on("request", (request) => {
      const method = request.method();
      let page: Page | null = null;
      try {
        page = request.frame().page();
      } catch {
        // A service worker's request has no frame.
      }
      if (page !== null && request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        this.documents.set(page, (this.documents.get(page) ?? 0) + 1);
      }
      if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
        return;
      }
      let source = "worker";
      if (page !== null) {
        if (!this.pageIds.has(page)) {
          this.pageIds.set(page, this.pageIds.size);
        }
        source = `page ${this.pageIds.get(page)}, document ${this.documents.get(page) ?? 0}`;
      }
      this.requests.push({
        method,
        url: request.url(),
        body: request.postData() ?? "",
        at: Date.now(),
        source,
      });
    });
  }

  /**
   * A file of the app the server did not find (a 404 under /assets/), as a record of the page
   * that asked for it: the probe sees a failed import, but not every miss rejects one.
   */
  private missingFile(response: Response): void {
    if (response.status() !== 404 || !new URL(response.url()).pathname.includes("/assets/")) {
      return;
    }
    let pageUrl = response.url();
    try {
      pageUrl = response.frame().page()?.url() ?? pageUrl;
    } catch {
      // A service worker's response has no frame.
    }
    this.runnerRecords += 1;
    this.keep({
      doc: "runner",
      seq: this.runnerRecords,
      at: Date.now(),
      url: pageUrl,
      type: "chunk",
      text: `404 ${new URL(response.url()).pathname}`,
    });
  }

  private runnerRecords = 0;

  private keep(record: Probe): void {
    this.probes.set(`${record.doc}:${record.seq}`, record);
  }

  /** Reads what no binding call delivered yet from the open pages, then judges everything. */
  async collect(): Promise<Glitch[]> {
    for (const context of this.contexts) {
      for (const page of context.pages()) {
        const read = page
          .evaluate(
            () => (window as unknown as { __kalzitGlitches?: Probe[] }).__kalzitGlitches ?? [],
          )
          .catch(() => [] as Probe[]);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<Probe[]>((resolve) => {
          timer = setTimeout(() => resolve([]), COLLECT_TIMEOUT_MS);
        });
        const records = await Promise.race([read, timeout]);
        clearTimeout(timer);
        for (const record of records) {
          this.keep(record);
        }
      }
    }
    return findGlitches([...this.probes.values()], this.requests);
  }
}

/** What the page checks look at: a data source and a dashboard with a variable and a panel. */
export interface World {
  sourceId: string;
  sourceName: string;
  dashboardId: string;
  dashboardTitle: string;
  /** A dashboard a provisioning set manages: marked "managed by files" and read-only. */
  managedDashboardId: string;
}

/**
 * Makes what the page checks look at: a data source, a dashboard with a variable and a panel, and
 * the same dashboard applied from files.
 */
export async function createWorld(): Promise<World> {
  const owner = await Api.owner();
  // A long name, as people give them: selects and lists have to fit it at 360 px.
  const sourceName = unique("Umsatzdaten der Regionen Nord, Ost, Süd und West");
  const sourceId = await owner.createSqliteSource(sourceName, join(fixturesDir(), "sales.db"));
  const dashboardTitle = unique("Übersicht");
  const dashboardId = await owner.createDashboard(regionDashboard(dashboardTitle, sourceId));
  // The same dashboard once more, applied from a file as `kalzit provision apply` sends it.
  const set = unique("world").replace(/[^A-Za-z0-9._-]/g, "-");
  const apply = () =>
    owner.context.post(`/api/orgs/${owner.orgId}/provisioning/apply`, {
      data: {
        set,
        prune: false,
        secretValues: {},
        files: [
          {
            path: "dashboards/regionen-aus-dateien.json",
            content: JSON.stringify({
              kind: "Dashboard",
              uid: `${set}-board`,
              spec: { model: regionDashboard(unique("Aus Dateien"), sourceId) },
            }),
          },
        ],
      },
    });
  // Workers start together and an apply takes the organization's lock: when another one
  // changed something in between, the server says so (409) and the apply is sent again.
  // Only that refusal is tried again; any other conflict is a failure to look at.
  const changedMeanwhile = async (answer: Awaited<ReturnType<typeof apply>>) =>
    answer.status() === 409 &&
    ((await answer.json()) as { error?: { reason?: string } }).error?.reason ===
      "provisioning.changed";
  let applied = await apply();
  for (let attempt = 0; attempt < 10 && (await changedMeanwhile(applied)); attempt += 1) {
    applied = await apply();
  }
  if (!applied.ok()) {
    throw new Error(`provisioning apply: ${applied.status()} ${await applied.text()}`);
  }
  const plan = (await applied.json()) as { plan: { changes: { resourceId: string }[] } };
  const managedDashboardId = plan.plan.changes[0]?.resourceId ?? "";
  await owner.dispose();
  return { sourceId, sourceName, dashboardId, dashboardTitle, managedDashboardId };
}

/**
 * Keeps WebAuthn inside the browser. The sign-in page asks for a passkey suggestion
 * (`navigator.credentials.get` with `mediation: "conditional"`, auth/passkeySignIn.ts) as soon as
 * it opens; without a virtual authenticator, Chromium on Windows hands that to the system's
 * WebAuthn API, which opened the "Windows Security" passkey dialog on the desktop of the machine
 * running the tests. Every page of a Chromium context gets a virtual authenticator, so the request
 * stays in the browser's virtual environment. It never answers (no simulated presence) and keeps
 * no discoverable credentials, so a test with an authenticator of its own (passkey-sign-in.spec.ts)
 * gets every answer from that one. (A launch flag cannot do it: a second `--disable-features`
 * replaces Playwright's own list instead of adding to it.)
 */
const quieted = new WeakMap<Page, Promise<void>>();

function quietPage(page: Page): Promise<void> {
  let done = quieted.get(page);
  if (done === undefined) {
    done = (async () => {
      try {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("WebAuthn.enable");
        await cdp.send("WebAuthn.addVirtualAuthenticator", {
          options: {
            protocol: "ctap2",
            // Not "internal": Chromium allows one internal authenticator per tab, and that one
            // belongs to tests with their own (passkey-sign-in.spec.ts).
            transport: "usb",
            hasResidentKey: false,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: false,
          },
        });
      } catch {
        // A page closed before the authenticator came: nothing to keep quiet.
      }
    })();
    quieted.set(page, done);
  }
  return done;
}

/** Gives every page of a Chromium context, now and later, the quiet authenticator. */
export async function quietWebAuthn(context: BrowserContext): Promise<void> {
  if (context.browser()?.browserType().name() !== "chromium") {
    return;
  }
  context.on("page", (page) => void quietPage(page));
  await Promise.all(context.pages().map(quietPage));
}

interface WorkerFixtures {
  /**
   * Whether this spec measures on the guard server (support/guard-server.ts) instead of the run's
   * server: `test.use({ guardServer: true })`, in the guard specs and the guard seed only.
   */
  guardServer: boolean;
  world: World;
  /**
   * Every context gets the quiet authenticator and lets its route handlers finish before it closes
   * (`settleBeforeClose`): the test's own, which Playwright opens with `browser.newContext()` too,
   * and those a test opens itself.
   */
  quietBrowser: undefined;
}

interface Fixtures {
  /**
   * Points this test at the guard server when `guardServer` is on, and back when it ends;
   * answers the server's address. Per test, because Playwright hands the environment a setup
   * project's worker leaves to the workers started after it.
   */
  guardEnv: string;
  consoleGuard: ConsoleGuard;
  /** The glitch sentinels, in every test (glitches.ts; e2e/README.md, "Glitch sentinels"). */
  glitches: Glitches;
  /** Whether the sentinels watch this test; off for the timing budgets (playwright.config.ts). */
  sentinels: boolean;
  /** A page in a context of its own (another person, another language), signed in. */
  pageAs: (email: string, password: string, options?: BrowserContextOptions) => Promise<Page>;
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  guardServer: [false, { scope: "worker", option: true }],
  guardEnv: [
    async ({ guardServer }, use) => {
      const restore = guardServer ? pointAtGuardServer() : undefined;
      try {
        await use(baseUrl());
      } finally {
        restore?.();
      }
    },
    { auto: true },
  ],
  quietBrowser: [
    async ({ browser }, use) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...args: Parameters<typeof browser.newContext>) => {
        const context = await newContext(...args);
        settleBeforeClose(context);
        await quietWebAuthn(context);
        return context;
      };
      await use(undefined);
      browser.newContext = newContext;
    },
    { scope: "worker", auto: true },
  ],
  context: async ({ context }, use) => {
    await quietWebAuthn(context);
    await use(context);
  },
  page: async ({ page, browserName }, use) => {
    if (browserName === "chromium") {
      await quietPage(page);
    }
    await use(page);
    await settleContext(page.context());
  },
  world: [
    // On the guard server the world is the seed's: one made per worker would add a dashboard
    // and a source for every worker, so a page's lists would hold as many as workers ran.
    async ({ guardServer }, use) => {
      await use(guardServer ? guardSeedWorld() : await createWorld());
    },
    { scope: "worker" },
  ],
  // The server picks a free port at start, so the address is known only after global setup.
  baseURL: async ({ guardEnv }, use) => {
    await use(guardEnv);
  },
  consoleGuard: [
    async ({ context }, use, testInfo) => {
      const allowed: RegExp[] = [];
      const guard = new Guard(allowed);
      await guard.watch(context);
      await use({
        allow: (pattern) => allowed.push(pattern),
        allowed,
        watch: (other) => guard.watch(other),
        drain: () => guard.drain(),
        styleNotices: () => guard.styleNotices(),
      });
      // The UI sweep writes down what the page logged; everywhere else it fails the test.
      if (REPORTING) {
        await testInfo.attach(CONSOLE_ATTACHMENT, {
          body: JSON.stringify(await guard.drain()),
          contentType: "application/json",
        });
        return;
      }
      await guard.finish();
    },
    { auto: true },
  ],
  sentinels: [SENTINELS_ON, { option: true }],
  glitches: [
    async ({ context, sentinels }, use, testInfo) => {
      const allowances: Allowance[] = [];
      const sentinel = new Sentinel(sentinels);
      await sentinel.watch(context);
      await use({
        allow: (category, pattern, reason) => {
          const allowance = { category, pattern, reason };
          checkAllowance(allowance);
          allowances.push(allowance);
        },
        watch: (other) => sentinel.watch(other),
      });
      if (!sentinels) {
        return;
      }
      const { open, allowed, unused } = applyAllowances(await sentinel.collect(), allowances);
      if (open.length + allowed.length + unused.length > 0) {
        await testInfo.attach(GLITCH_ATTACHMENT, {
          body: JSON.stringify({ open, allowed, unused }),
          contentType: "application/json",
        });
      }
      // The UI sweep reports them too: WebKit counts a part as failed when the page is left while
      // it still loads, which the walks do all the time.
      const failing = REPORTING ? [] : gatingFailures(open, GATING, KNOWN_GLITCHES);
      if (failing.length > 0) {
        const lines = failing.map((one) => `${one.category}: ${one.detail} (${one.url})`);
        throw new Error(
          `Glitches in a gating category (support/glitch-policy.ts):\n${lines.join("\n")}`,
        );
      }
    },
    { auto: true },
  ],
  pageAs: async ({ browser, consoleGuard, glitches }, use) => {
    const contexts: BrowserContext[] = [];
    const guard = new Guard(consoleGuard.allowed);
    await use(async (email, password, options = {}) => {
      const context = await browser.newContext({ baseURL: baseUrl(), locale: "en-US", ...options });
      contexts.push(context);
      await guard.watch(context);
      await glitches.watch(context);
      const page = await context.newPage();
      await signIn(page, email, password, options.locale?.startsWith("de") ? "de" : "en");
      return page;
    });
    // Checked while the pages are open, so pending style checks can still look at them.
    try {
      for (const context of contexts) {
        await settleContext(context);
      }
      await guard.finish();
    } finally {
      for (const context of contexts) {
        await context.close();
      }
    }
  },
});

export { expect };

/**
 * Waits for the route handlers still under way on a page or context before it closes. A handler
 * that fetches the server's answer and rewrites it (route.fetch, then json) may still run when
 * the test ends, e.g. for a request the page made after the last assertion; closing the context
 * under it fails the test with "Response has been disposed". Waiting lets it finish first; every
 * assertion has already run. A page or context the test closed itself (the visual stage does)
 * has nothing left to wait for, so an error counts only while it is still open.
 */
async function settleRoutes(
  target: Pick<Page, "unrouteAll">,
  closed: () => boolean,
): Promise<void> {
  if (closed()) {
    return;
  }
  try {
    await target.unrouteAll({ behavior: "wait" });
  } catch (error) {
    if (!closed()) {
      throw error;
    }
  }
}

/** The contexts that have closed, whoever closed them. */
const closedContexts = new WeakSet<BrowserContext>();

/**
 * Lets every handler of a context and its pages finish. The context comes first: a page's handler
 * may hand its request on to the context's (route.fallback), and Playwright answers a request
 * itself once the routes of the page it came through are gone, so the context's handler would fail
 * with "Route is already handled". Handed on after the context's routes are gone, it simply goes
 * to the server.
 */
async function settleContext(context: BrowserContext): Promise<void> {
  const closed = () => closedContexts.has(context);
  await settleRoutes(context, closed);
  for (const page of context.pages()) {
    await settleRoutes(page, () => page.isClosed() || closed());
  }
}

/**
 * Makes a context settle whenever it closes, whoever closes it: closing throws away the answers a
 * handler has fetched and not read yet, those of the guard clock (support/guard-clock.ts) too.
 */
function settleBeforeClose(context: BrowserContext): void {
  context.once("close", () => closedContexts.add(context));
  const close = context.close.bind(context);
  context.close = async (options) => {
    await settleContext(context);
    await close(options);
  };
}

/**
 * Signs in through the sign-in page and waits for the app: its account button, which shows in the
 * sidebar and, on a narrow screen, in the top bar (the navigation is in the closed drawer there).
 */
export async function signIn(
  page: Page,
  email: string,
  password: string,
  language: "de" | "en" = "en",
): Promise<void> {
  await page.goto("/login");
  await page.getByLabel(t("access.login.email", {}, language)).fill(email);
  await page.getByLabel(t("access.login.password", {}, language), { exact: true }).fill(password);
  await page.getByRole("button", { name: t("access.login.submit", {}, language) }).click();
  await expect(page.getByRole("button", { name: t("userMenu.label", {}, language) })).toBeVisible();
}

/**
 * Signs in without a page, for tests that go straight to an address. After `signIn` the start page
 * is still loading, and leaving it cuts its requests off, which WebKit reports as errors of the
 * page ("... due to access control checks").
 */
export async function signInByRequest(page: Page, email: string, password: string): Promise<void> {
  const answer = await page.request.post("/api/auth/login", { data: { email, password } });
  expect(answer.status(), "sign in").toBe(200);
}

/** Signs in as the owner, or as the owner's German twin for German runs. */
export function signInOwner(page: Page, language: "de" | "en" = "en"): Promise<void> {
  return language === "de"
    ? signIn(page, OWNER_DE.email, OWNER_DE.password, language)
    : signIn(page, OWNER.email, OWNER.password, language);
}
