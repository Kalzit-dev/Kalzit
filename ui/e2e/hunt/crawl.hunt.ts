import type { Browser, BrowserContext, Page } from "@playwright/test";
import { Api, baseUrl, OWNER, OWNER_DE, unique } from "../support/api";
import { auditLayout } from "../support/audit";
import { isReadOnlyPost } from "../support/glitches";
import { catalogs, type Language } from "../support/i18n";
import { test as base, type World } from "../support/test";
import { auditTexts } from "../support/text-rules";
import { ALLOWED } from "../sweep/allow";
import { ALLOWED_TEXTS, SEEDED_NAMES } from "../sweep/allow-texts";
import {
  ALL_PAGES,
  type FullPage,
  HANDBOOK,
  HANDBOOK_FIRST,
  type MoreExtras,
  seedMore,
} from "../sweep/more-pages";
import { measureBoxes } from "./boxes";
import { type Found, shotPath, writeFound } from "./report";

/**
 * The crawler: opens each page of the sweep's list in a role, a language, a theme and a width,
 * uses every control on it, and opens what those open, one level deep. No change reaches the
 * server: each one is answered with an error, which the page then has to show. What looks wrong
 * is tried again on the page opened anew and written down only when it happens both times.
 *
 * It reports and does not fail: what it writes to `.output/hunt` is a list to look through. Run it
 * with `npx playwright test -c e2e/hunt.config.ts`, `--grep use:` for the variants that use the
 * controls and `--shard` over several jobs (about 30 minutes in each of 15).
 *
 * `HUNT_PAGES` (a regular expression) narrows the pages, `--grep` the variants.
 */

type Role = "server admin" | "admin" | "editor" | "viewer";
interface Variant {
  role: Role;
  language: Language;
  theme: "light" | "dark";
  width: number;
  /** Uses the controls; otherwise the page is only opened and measured. */
  uses: boolean;
}

const USED = new Set([
  "server admin en light 1280",
  "server admin de dark 390",
  "server admin de dark 1280",
  "server admin en light 390",
  "admin en dark 1280",
  "admin de light 390",
  "editor de light 1280",
  "editor en dark 390",
  "viewer en light 1280",
  "viewer de dark 390",
]);
const nameOf = (v: Omit<Variant, "uses">) => `${v.role} ${v.language} ${v.theme} ${v.width}`;
const VARIANTS: Variant[] = (["server admin", "admin", "editor", "viewer"] as const).flatMap(
  (role) =>
    (["en", "de"] as const).flatMap((language) =>
      (["light", "dark"] as const).flatMap((theme) =>
        [1280, 390].map((width) => {
          const one = { role, language, theme, width };
          return { ...one, uses: USED.has(nameOf(one)) };
        }),
      ),
    ),
);

const WANTED = new RegExp(process.env.HUNT_PAGES || ".");
const PAGES = ALL_PAGES.filter(
  ({ name }) => WANTED.test(name) && (!name.startsWith(HANDBOOK) || name === HANDBOOK_FIRST),
);

/**
 * Requests that only read, beside the list the sentinels keep (`isReadOnlyPost`). Named one by one:
 * other routes that end in "check" ask an outside server (updates, Jira) and are refused.
 */
const ALSO_READS =
  /\/variables\/[^/]+\/options$|\/alerting\/policies\/route$|\/patterns\/parse$|\/setup\/check$/;

const TEST_MS = 240_000;
const BUDGET_MS = 190_000;
const MAX_INNER = 16;
const PER_KIND = 2;

type Account = { cookies: Awaited<ReturnType<BrowserContext["cookies"]>> };

const test = base.extend<
  object,
  { extras: MoreExtras; account: (role: Role, language: Language) => Promise<Account> }
>({
  extras: [
    async ({ world }, use) => {
      await use(await seedMore(world));
    },
    { scope: "worker" },
  ],
  account: [
    async ({ browser }, use) => {
      const kept = new Map<string, Promise<Account>>();
      const make = async (role: Role, language: Language): Promise<Account> => {
        let who: { email: string; password: string } = language === "de" ? OWNER_DE : OWNER;
        if (role !== "server admin") {
          const owner = await Api.owner();
          who = await owner.createMember(unique(`Hunt ${role} ${language}`), role);
          await owner.dispose();
        }
        const context = await browser.newContext({ baseURL: baseUrl() });
        const login = await context.request.post("/api/auth/login", {
          data: { email: who.email, password: who.password },
        });
        if (!login.ok()) throw new Error(`sign in: ${login.status()} ${await login.text()}`);
        const set = await context.request.patch("/api/me/preferences", { data: { language } });
        if (!set.ok()) throw new Error(`language: ${set.status()} ${await set.text()}`);
        const cookies = await context.cookies();
        await context.close();
        return { cookies };
      };
      await use((role, language) => {
        const key = `${role} ${language}`;
        const one = kept.get(key) ?? make(role, language);
        kept.set(key, one);
        return one;
      });
    },
    { scope: "worker" },
  ],
});

const OVERLAYS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** Runs in every document: counts what changes, so a click without any effect can be told. */
function countChanges(): void {
  const log = { changes: 0 };
  (window as unknown as { __hunt: typeof log }).__hunt = log;
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes" && record.attributeName?.startsWith("data-hunt")) continue;
      log.changes += 1;
    }
  }).observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
  document.addEventListener(
    "scroll",
    () => {
      log.changes += 1;
    },
    { capture: true, passive: true },
  );
}

interface Control {
  key: string;
  nth: number;
  label: string;
  /** Already chosen: a click on it may well do nothing. */
  chosen: boolean;
  index: number;
}

/** Runs in the page: marks the controls of a part and names them. */
function markControls({
  scope,
  overlays,
  perKind,
}: {
  scope: "main" | "body" | "new";
  overlays: string;
  perKind: number;
}) {
  for (const old of document.querySelectorAll("[data-hunt]")) old.removeAttribute("data-hunt");
  const shown = (e: Element) => {
    const r = e.getBoundingClientRect();
    return (
      r.width > 1 &&
      r.height > 1 &&
      (e as HTMLElement).checkVisibility({ visibilityProperty: true, opacityProperty: true })
    );
  };
  const newest = [...document.querySelectorAll(overlays)]
    .filter((e) => shown(e) && !e.hasAttribute("data-hunt-old"))
    .at(-1);
  const root =
    scope === "new"
      ? newest
      : scope === "main"
        ? (document.querySelector("main") ?? document.body)
        : document.body;
  const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].map(
    (a) => a.getAttribute("href") ?? "",
  );
  if (root === undefined) return { controls: [], links };
  const counts = new Map<string, number>();
  const kinds = new Map<string, number>();
  const controls = [];
  let index = 0;
  const wanted =
    'button, summary, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role^="menuitem"], [role="option"], input[type="checkbox"], input[type="radio"]';
  for (const e of root.querySelectorAll<HTMLElement>(wanted)) {
    if (!shown(e) || e.closest("[inert]") !== null || e.matches("a[href]")) continue;
    if (e.matches(":disabled") || e.closest('[aria-disabled="true"]') !== null) continue;
    if (e.matches('input:not([type="checkbox"]):not([type="radio"]), textarea')) continue;
    const label = (e.getAttribute("aria-label") ?? e.getAttribute("title") ?? e.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
    const role = e.getAttribute("role") ?? e.tagName.toLowerCase();
    const key = `${role}|${label}|${[...e.classList].slice(0, 3).join(".")}`;
    const nth = counts.get(key) ?? 0;
    counts.set(key, nth + 1);
    // Rows of a list repeat their controls: two of a kind tell as much as fifty.
    const holder = e.parentElement;
    const kind = `${role}|${[...e.classList].join(".")}|${holder?.className}|${holder?.parentElement?.className}`;
    const seen = kinds.get(kind) ?? 0;
    kinds.set(kind, seen + 1);
    e.setAttribute("data-hunt", String(index));
    const chosen =
      (["aria-selected", "aria-checked", "aria-pressed"].some(
        (a) => e.getAttribute(a) === "true",
      ) &&
        role !== "switch" &&
        role !== "checkbox") ||
      e.hasAttribute("aria-current") ||
      (e.matches('input[type="radio"]') && (e as HTMLInputElement).checked);
    const repeated =
      seen >= perKind &&
      e.closest(
        'li, tr, [role="row"], [role="option"], [role="listbox"], [role="tree"], .cm-editor',
      ) !== null;
    controls.push({ key, nth, label: `${role} "${label}"`, chosen, index, repeated });
    index += 1;
  }
  return {
    controls: controls.filter((c) => !c.repeated).map(({ repeated: _r, ...c }) => c),
    links,
  };
}

/** The kinds of findings this worker has a picture of. */
const pictured = new Set<string>();

const cut = (text: string, length = 300) => text.replace(/\s+/g, " ").slice(0, length);

class Crawl {
  readonly found: Found[] = [];
  readonly links = new Set<string>();
  readonly stats = { controls: 0, used: 0, overlays: 0, unfinished: 0, notReady: "" };
  private readonly until = Date.now() + BUDGET_MS;
  private path: string[] = [];
  private readonly known = new Set<string>();
  private effects = 0;
  private refused: string[] = [];
  private readonly noise: Found[] = [];
  /** The page never showed what it is known by: waiting for it each time costs the whole walk. */
  private late = false;

  constructor(
    private readonly page: Page,
    private readonly one: FullPage,
    private readonly variant: Variant,
    private readonly world: World,
    private readonly extras: MoreExtras,
  ) {
    page.on("dialog", (dialog) => void dialog.accept().catch(() => {}));
    page.on("filechooser", () => {
      this.effects += 1;
    });
    page.on("download", () => {
      this.effects += 1;
    });
    page.on("popup", (other) => {
      this.effects += 1;
      void other.close().catch(() => {});
    });
    page.on("request", () => {
      this.effects += 1;
    });
    page.on("pageerror", (error) => this.note("uncaught", error.message));
    page.on("console", (message) => {
      if (message.type() !== "error" && message.type() !== "warning") return;
      const text = message.text();
      if (/Failed to load resource|style-src|inline style|GPU stall|WebGL/i.test(text)) return;
      this.note("console", text);
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (response.status() < 400 || response.headers()["x-hunt"] === "refused") return;
      if (url.pathname === "/api/me" && response.status() === 401) return;
      this.note(
        "failed-request",
        `${response.status()} ${response.request().method()} ${url.pathname}`,
      );
    });
  }

  private note(rule: string, text: string): void {
    this.noise.push({ rule, page: this.one.name, path: [...this.path], detail: cut(text) });
  }

  async refuseChanges(): Promise<void> {
    await this.page.context().route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const reads = ["GET", "HEAD", "OPTIONS"].includes(request.method());
      if (reads || isReadOnlyPost(request.url()) || ALSO_READS.test(path)) {
        return route.fallback();
      }
      this.refused.push(`${request.method()} ${path}`);
      return route.fulfill({
        status: 500,
        headers: { "x-hunt": "refused" },
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "internal", message: "refused by the hunt" } }),
      });
    });
  }

  async open(): Promise<void> {
    this.path = [];
    await this.page.goto(this.one.path(this.world, this.extras), { timeout: 20_000 });
    const ready = this.one.ready(this.page, this.world, this.variant.language).then(
      () => "",
      (error: Error) => cut(error.message, 160),
    );
    const late = new Promise<string>((done) =>
      setTimeout(() => done("not ready in time"), this.late ? 1_500 : 9_000),
    );
    const reason = await Promise.race([ready, late]);
    if (reason !== "" && this.stats.notReady === "") {
      this.stats.notReady = reason;
      await this.page
        .screenshot({ path: shotPath(`not-ready ${nameOf(this.variant)} ${this.one.name}`) })
        .catch(() => {});
    }
    this.late ||= reason !== "";
    await this.page.waitForLoadState("networkidle", { timeout: 1_500 }).catch(() => {});
  }

  private add(rule: string, detail: string): void {
    this.found.push({ rule, page: this.one.name, path: [...this.path], detail: cut(detail, 500) });
  }

  /** Measures what stands on the screen; what the page showed before is not told again. */
  async look(): Promise<void> {
    const { page, one, variant } = this;
    const tell = async (rule: string, element: string, detail: string) => {
      const key = `${rule}|${element}|${detail.replace(/[\d.,]+/g, "#")}`;
      if (this.known.has(key)) return;
      this.known.add(key);
      this.add(rule, `${element}: ${detail}`);
      // One picture of each kind a worker meets, with the place marked.
      const kind = `${rule}|${element}`;
      if (pictured.has(kind)) return;
      pictured.add(kind);
      await this.picture(rule, element);
    };
    for (const box of await page.evaluate(measureBoxes))
      await tell(box.rule, box.element, box.detail);
    const layout = await auditLayout(page, one.name, ALLOWED);
    const texts = await auditTexts(page, one.name, variant.language, ALLOWED_TEXTS, SEEDED_NAMES);
    for (const finding of [...layout, ...texts]) {
      if (finding.allowed !== undefined || finding.element.includes("dashboard--kiosk")) continue;
      if (
        !["overflow", "text", "clipped", "overlap"].some((word) => finding.check.includes(word)) &&
        finding.severity !== "broken"
      )
        continue;
      // A text for screen readers only, or a switch drawn beside its box, is not cut.
      const beside =
        finding.check.startsWith("clipped") &&
        (await page.evaluate((name) => {
          try {
            return document.querySelector(name)?.querySelector(".visually-hidden, input") != null;
          } catch {
            return false;
          }
        }, finding.element));
      if (beside) continue;
      await tell(finding.check, finding.element, finding.detail);
    }
  }

  private async picture(rule: string, element: string): Promise<void> {
    const { page, one, variant } = this;
    const marked = await page
      .evaluate(
        ({ name, scrolls }) => {
          let at: Element | null = null;
          try {
            at = document.querySelector(name);
          } catch {
            return false;
          }
          if (!(at instanceof HTMLElement)) return false;
          if (scrolls) at.scrollTop = at.scrollHeight;
          else at.scrollIntoView({ block: "center" });
          at.style.setProperty("outline", "2px dashed magenta", "important");
          return true;
        },
        { name: element, scrolls: rule === "empty-scroll" },
      )
      .catch(() => false);
    await page
      .screenshot({ path: shotPath(`${rule} ${nameOf(variant)} ${one.name} ${element}`) })
      .catch(() => {});
    if (!marked) return;
    await page
      .evaluate(
        (name) =>
          (document.querySelector(name) as HTMLElement | null)?.style.removeProperty("outline"),
        element,
      )
      .catch(() => {});
  }

  private async overlays(): Promise<number> {
    return this.page.evaluate(
      (selector) =>
        [...document.querySelectorAll<HTMLElement>(selector)].filter(
          (e) =>
            !e.hasAttribute("data-hunt-old") &&
            e.checkVisibility({ visibilityProperty: true }) &&
            e.getBoundingClientRect().height > 1,
        ).length,
      OVERLAYS,
    );
  }

  /** What stands open already is no answer to the next click. */
  private keepOverlays(): Promise<void> {
    return this.page.evaluate((selector) => {
      for (const e of document.querySelectorAll(selector)) e.setAttribute("data-hunt-old", "");
    }, OVERLAYS);
  }

  private async controls(scope: "main" | "body" | "new"): Promise<Control[]> {
    const { controls, links } = await this.page.evaluate(markControls, {
      scope,
      overlays: OVERLAYS,
      perKind: PER_KIND,
    });
    for (const link of links) this.links.add(link);
    return controls as Control[];
  }

  /** Clicks the control and tells what came of it. */
  private async click(
    control: Control,
    scope: "main" | "body" | "new",
  ): Promise<"gone" | "covered" | "nothing" | "layer" | "changed" | "left"> {
    const now = (await this.controls(scope)).find(
      (c) => c.key === control.key && c.nth === control.nth,
    );
    if (now === undefined) return "gone";
    const target = this.page.locator(`[data-hunt="${now.index}"]`);
    const url = this.page.url();
    const before = await this.page.evaluate(
      () => (window as unknown as { __hunt: { changes: number } }).__hunt.changes,
    );
    await this.keepOverlaysExceptNew(scope);
    this.effects = 0;
    this.refused = [];
    try {
      // Some controls show, and take a click, only while the pointer is on their box.
      await target.hover({ timeout: 800, force: true }).catch(() => {});
      await target.click({ timeout: 2_500 });
    } catch (error) {
      const message = String(error);
      return /intercepts pointer events/.test(message) ? "covered" : "gone";
    }
    await this.page.waitForTimeout(350);
    if (this.page.url() !== url) {
      await this.page.waitForLoadState("networkidle", { timeout: 1_500 }).catch(() => {});
      return "left";
    }
    if (this.refused.length > 0) await this.refusalShown();
    if ((await this.overlays()) > 0) return "layer";
    let after = await this.page.evaluate(
      () => (window as unknown as { __hunt?: { changes: number } }).__hunt?.changes ?? -1,
    );
    if (after === before && this.effects === 0) {
      await this.page.waitForTimeout(700);
      after = await this.page.evaluate(
        () => (window as unknown as { __hunt?: { changes: number } }).__hunt?.changes ?? -1,
      );
    }
    return after === before && this.effects === 0 ? "nothing" : "changed";
  }

  private async keepOverlaysExceptNew(_scope: string): Promise<void> {
    await this.keepOverlays();
  }

  private silent: string | null = null;
  /** A change the server refused has to leave a word on the page. */
  private async refusalShown(): Promise<void> {
    const starts = Object.entries(catalogs[this.variant.language])
      .filter(([key]) => key.startsWith("errors."))
      .map(([, text]) => text.split(/[.{]/)[0] ?? "")
      .filter((text) => text.length > 8);
    const shown = await this.page
      .waitForFunction(
        (texts) => {
          const alert = [
            ...document.querySelectorAll<HTMLElement>(
              '[role="alert"], .toast--error, .field__error',
            ),
          ].some((e) => e.checkVisibility() && (e.textContent ?? "").trim() !== "");
          // biome-ignore lint/performance/useDomNodeTextContent: only what a person can see counts
          return alert || texts.some((text) => document.body.innerText.includes(text));
        },
        starts,
        { timeout: 4_000 },
      )
      .then(
        () => true,
        () => false,
      );
    this.silent = shown ? null : this.refused.join(", ");
  }

  /** Tries once more on the page opened anew; true when the same comes of it. */
  private async again(
    steps: { control: Control; scope: "main" | "body" | "new" }[],
    same: (last: string) => Promise<boolean>,
  ): Promise<boolean> {
    const path = this.path;
    await this.open();
    this.path = path;
    let last = "";
    for (const { control, scope } of steps) last = await this.click(control, scope);
    return same(last);
  }

  private async judge(
    steps: { control: Control; scope: "main" | "body" | "new" }[],
    result: string,
  ): Promise<void> {
    const control = steps.at(-1)?.control;
    if (control === undefined) return;
    if (this.silent !== null) {
      const what = this.silent;
      this.silent = null;
      if (await this.again(steps, async () => this.silent !== null))
        this.add("silent-refusal", what);
      this.silent = null;
      return;
    }
    if (result === "nothing" && !control.chosen) {
      if (await this.again(steps, async (last) => last === "nothing"))
        await this.shot("dead-control", "nothing changes on the page and nothing is sent");
    } else if (result === "covered") {
      if (await this.again(steps, async (last) => last === "covered"))
        await this.shot(
          "covered-control",
          "something else lies over the control and takes the click",
        );
    }
  }

  private async shot(rule: string, detail: string): Promise<void> {
    this.add(rule, detail);
    await this.page
      .screenshot({
        path: shotPath(`${rule} ${nameOf(this.variant)} ${this.one.name} ${this.path.join(" ")}`),
      })
      .catch(() => {});
  }

  /** Escape closes the layer and gives the focus back. */
  private async close(): Promise<{ closed: boolean; focus: string }> {
    await this.page.keyboard.press("Escape");
    for (let i = 0; i < 8 && (await this.overlays()) > 0; i += 1)
      await this.page.waitForTimeout(100);
    await this.page.waitForTimeout(100);
    const focus = await this.page.evaluate(() =>
      document.activeElement === null || document.activeElement === document.body
        ? "nowhere"
        : "somewhere",
    );
    return { closed: (await this.overlays()) === 0, focus };
  }

  async walk(): Promise<void> {
    await this.look();
    // A page that opens with a dialog or a menu: what lies under it cannot be used.
    const scope =
      (await this.overlays()) > 0
        ? "new"
        : this.one.name === "home" || this.one.name === "dashboard"
          ? "body"
          : "main";
    const all = await this.controls(scope);
    const print = async () =>
      (await this.controls(scope)).map((c) => `${c.key}#${c.nth}`).join("\n");
    const fresh = all.map((c) => `${c.key}#${c.nth}`).join("\n");
    this.stats.controls = all.length;
    for (const [at, control] of all.entries()) {
      if (Date.now() > this.until) {
        this.stats.unfinished = all.length - at;
        break;
      }
      this.path = [control.label];
      const outer = { control, scope } as const;
      const result = await this.click(control, scope);
      this.stats.used += 1;
      const silent = this.silent !== null;
      if (silent || result === "nothing" || result === "covered") await this.judge([outer], result);
      if (result === "layer") {
        this.stats.overlays += 1;
        await this.look();
        const inner = (await this.controls("new")).slice(0, MAX_INNER);
        const first = await this.close();
        if (!first.closed || first.focus === "nowhere") {
          await this.again([outer], async () => true);
          const second = await this.close();
          if (!first.closed && !second.closed)
            await this.shot("escape-does-nothing", "the layer stays open after Escape");
          else if (
            first.closed &&
            second.closed &&
            second.focus === "nowhere" &&
            first.focus === "nowhere"
          )
            this.add("focus-lost", "after Escape the focus is nowhere");
        }
        for (const part of inner) {
          if (Date.now() > this.until) break;
          await this.open();
          this.path = [control.label, part.label];
          if ((await this.click(control, scope)) !== "layer") break;
          // The layer just opened is where the next control is looked for.
          await this.page.evaluate(() => {
            for (const e of document.querySelectorAll("[data-hunt-old]"))
              e.removeAttribute("data-hunt-old");
          });
          const came = await this.click(part, "new");
          this.stats.used += 1;
          if (this.silent !== null || came === "nothing" || came === "covered") {
            await this.judge([outer, { control: part, scope: "new" }], came);
          } else if (came !== "gone") {
            await this.look();
            if (came === "layer") {
              this.stats.overlays += 1;
              const one = await this.close();
              if (!one.closed)
                await this.shot("escape-does-nothing", "the inner layer stays open after Escape");
              else if (one.focus === "nowhere")
                this.add("focus-lost", "after Escape in the inner layer the focus is nowhere");
            }
          }
        }
        await this.open();
        continue;
      }
      if (result === "changed") await this.look();
      if (result !== "changed" || silent || (await print()) !== fresh) await this.open();
    }
  }

  /** Errors of the console and the server, each once with the first way there. */
  finish(): Found[] {
    const seen = new Set<string>();
    for (const one of this.noise) {
      const key = `${one.rule}|${one.detail.replace(/[0-9a-f-]{20,}|\d+/g, "#")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      this.found.push(one);
    }
    return this.found;
  }
}

async function contextOf(browser: Browser, variant: Variant): Promise<BrowserContext> {
  const phone = variant.width < 768;
  return browser.newContext({
    baseURL: baseUrl(),
    locale: variant.language === "de" ? "de-DE" : "en-US",
    timezoneId: "Europe/Berlin",
    colorScheme: variant.theme,
    reducedMotion: "reduce",
    viewport: { width: variant.width, height: phone ? 844 : 800 },
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
  });
}

// The probes of support/glitches.ts would count as changes of the page.
test.use({ sentinels: false });

for (const variant of VARIANTS) {
  for (const one of PAGES) {
    const visitor = one.signedOut === true;
    if (visitor && variant.role !== "server admin") continue;
    if (one.as === "reader" && variant.role !== "editor") continue;
    test(`${variant.uses ? "use" : "look"}: ${nameOf(variant)}: ${one.name}`, async ({
      browser,
      world,
      extras,
      account,
    }) => {
      test.setTimeout(TEST_MS);
      const context = await contextOf(browser, variant);
      try {
        if (!visitor)
          await context.addCookies((await account(variant.role, variant.language)).cookies);
        await context.addInitScript(countChanges);
        const page = await context.newPage();
        const crawl = new Crawl(page, one, variant, world, extras);
        await crawl.refuseChanges();
        await one.prepare?.(page, world);
        let broke = "";
        try {
          await crawl.open();
          if (variant.uses) await crawl.walk();
          else await crawl.look();
        } catch (error) {
          broke = cut(String(error), 600);
        }
        writeFound(`${nameOf(variant)} ${one.name}`, {
          variant: nameOf(variant),
          page: one.name,
          url: page.url(),
          broke,
          stats: crawl.stats,
          found: crawl.finish(),
          links: [...crawl.links],
        });
      } finally {
        await context.close();
      }
    });
  }
}
