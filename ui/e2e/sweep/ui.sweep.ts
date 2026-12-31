import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { baseUrl } from "../support/api";
import {
  auditFocus,
  auditLayout,
  CHECKS,
  contentHeight,
  type Finding,
  measure,
} from "../support/audit";
import { seriousViolations } from "../support/axe";
import { CHROMIUM_ONLY } from "../support/glitches";
import { phoneContext } from "../support/layout-rules";
import { appRoutes, matchesRoute } from "../support/routes";
import { limitsOf } from "../support/sweep-limits";
import { SWEEP_MODE } from "../support/sweep-mode";
import type { Retry } from "../support/sweep-seen";
import { test as base, expect, signIn, signInOwner, type World } from "../support/test";
import { auditTexts } from "../support/text-rules";
import { ALLOWED } from "./allow";
import { ALLOWED_TEXTS, SEEDED_NAMES } from "./allow-texts";
import {
  ALL_PAGES,
  asked,
  endedRight,
  type FullPage,
  fileName,
  knownAddresses,
  type MoreExtras,
  mayShowError,
  seedMore,
} from "./more-pages";
import {
  type EngineFile,
  type PageResult,
  SWEEP_DIR,
  type Unseen,
  type Variant,
  type VariantResult,
  variantName,
} from "./report";
import {
  closePages,
  consoleFinding,
  errorShown,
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
 * The UI sweep (`npm run e2e:sweep`): every page in each theme, language and width, with the
 * checks of support/audit.ts, the text rules (support/text-rules.ts) and axe. Findings go into
 * the report (e2e/.output/ui-sweep), never into a failed test; the checklist and the findings of
 * the last pass are in docs/quality/ui-pass-2026-11.md. Roles and server answers are walked in
 * answers.sweep.ts.
 */

const test = base.extend<object, { extras: MoreExtras }>({
  extras: [
    async ({ world }, use) => {
      await use(await seedMore(world));
    },
    { scope: "worker" },
  ],
});

/** The height of the window at each width a run may ask for (KALZIT_SWEEP_WIDTHS). */
const HEIGHTS: Readonly<Record<number, number>> = {
  360: 780,
  390: 844,
  768: 1024,
  1024: 768,
  1280: 800,
  1440: 900,
  1920: 1080,
  2560: 1440,
  3440: 1440,
};
const WIDTHS = (process.env.KALZIT_SWEEP_WIDTHS ?? "1440,1024,390").split(",").map(Number);

const VARIANTS: Variant[] = (["light", "dark"] as const).flatMap((theme) =>
  (["en", "de"] as const).flatMap((language) =>
    WIDTHS.map((width) => {
      const height = HEIGHTS[width];
      if (height === undefined) {
        throw new Error(`KALZIT_SWEEP_WIDTHS: ${width} is none of ${Object.keys(HEIGHTS).join()}`);
      }
      return { theme, language, width, height };
    }),
  ),
);
/** Below this width the page opens as on a phone: touch, no hover, a mobile viewport. */
const PHONE_BELOW = 768;

const PAGES = ALL_PAGES.filter((page) => asked(page.name));
/** The tallest screenshot; a longer page is cut there. */
const MAX_SHOT_HEIGHT = 6000;

/**
 * axe takes Firefox's page process down on pages with many controls ("Page crashed" on about every
 * third page), and with it every check after it. Its rules read the document, not the engine, so
 * Chromium and WebKit answer them; Firefox's report names them as not applicable.
 */
const AXE_RUNS = SWEEP_MODE.browser !== "firefox";

/** An axe rule the page breaks, as support/axe.ts writes it ("rule (impact): help", elements). */
function axeFinding(text: string): Finding {
  const [head = "", first = ""] = text.split("\n");
  return {
    check: "axe",
    severity: head.includes("(critical)") ? "broken" : "off",
    element: first.trim().split(": ")[0] ?? "",
    label: "",
    kind: head,
    detail: text.replace(/\s+/g, " ").slice(0, 600),
  };
}

/** One look at a page: its tab, and how far it came. */
interface Look {
  page: Page;
  path: string;
  at: (step: string) => void;
}

async function visit(
  { page, path, at }: Look,
  sweepPage: FullPage,
  variant: Variant,
  world: World,
): Promise<PageResult> {
  const started = Date.now();
  const findings: Finding[] = [];
  const notSeen: Unseen[] = [];
  const miss = (kind: string, error: unknown) => {
    findings.push(problem(kind, error));
    notSeen.push(unseen(kind, error));
  };
  const shot = join("shots", variantName(variant), `${fileName(sweepPage.name)}.jpg`);
  let reached = false;
  try {
    at("it was prepared");
    await sweepPage.prepare?.(page, world);
    at("its address was loading");
    await page.goto(path);
    at("it came to its state");
    await sweepPage.ready(page, world, variant.language);
    at("it came to rest");
    await settle(page);
    reached = true;
    const ended = new URL(page.url()).pathname;
    const phone = variant.width < PHONE_BELOW;
    if (!endedRight(sweepPage.name, path, ended, { phone })) {
      miss("the page led to another address", `opened ${path}, ended at ${ended}`);
    }
    const error = mayShowError(sweepPage.name)
      ? undefined
      : await errorShown(page, variant.language);
    if (error !== undefined) miss("an error page in place of the page", `it says "${error}"`);
    at("its layout was read");
    findings.push(...(await auditLayout(page, sweepPage.name, ALLOWED)));
    findings.push(
      ...(await auditTexts(page, sweepPage.name, variant.language, ALLOWED_TEXTS, SEEDED_NAMES)),
    );
    at("axe ran");
    findings.push(...(AXE_RUNS ? await seriousViolations(page) : []).map(axeFinding));
  } catch (error) {
    // A page that did not come to its state is looked at once more (`lookAgain`).
    if (!reached) throw error;
    miss("the checks did not run", error);
  }
  let shown: string | undefined;
  let cut = false;
  try {
    at("its picture was taken");
    // The whole page in one picture: the window grows until nothing scrolls.
    const whole = await contentHeight(page);
    const height = Math.min(whole, MAX_SHOT_HEIGHT);
    if (height > variant.height) {
      await page.setViewportSize({ width: variant.width, height });
      await settle(page);
    }
    const measured = await measure(page, findings);
    findings.splice(0, findings.length, ...measured);
    if (wantsShot(findings)) {
      await page.screenshot({ path: join(SWEEP_DIR, shot), type: "jpeg", quality: 72 });
      shown = shot.replaceAll("\\", "/");
      cut = whole > height;
    }
    at("the focus went through it");
    findings.push(...(await auditFocus(page, sweepPage.name, ALLOWED)));
  } catch (error) {
    miss("the screenshot or the focus check did not run", error);
  }
  const url = new URL(page.url());
  at("it was closed");
  await page.close();
  return {
    page: sweepPage.name,
    path,
    url: url.pathname,
    ...(shown === undefined ? {} : { shot: shown }),
    ...(cut ? { cut } : {}),
    ...(notSeen.length === 0 ? {} : { unseen: notSeen }),
    ms: Date.now() - started,
    findings: findings.map(({ ref: _ref, ...finding }) => finding),
  };
}

for (const variant of VARIANTS) {
  const locale = variant.language === "de" ? "de-DE" : "en-US";
  const viewport = { width: variant.width, height: variant.height };
  const device = variant.width < PHONE_BELOW ? phoneContext(SWEEP_MODE.browser) : {};

  test.describe(`${variant.theme}, ${variant.language}, ${variant.width} px`, () => {
    test.use({ colorScheme: variant.theme, locale, viewport, ...device });

    test("every page", async ({ browser, context, world, extras, consoleGuard, glitches }) => {
      const started = Date.now();
      mkdirSync(join(SWEEP_DIR, "shots", variantName(variant)), { recursive: true });
      const signIns: Retry[] = [];
      const page = await signedIn(context, signIns, (tab) => signInOwner(tab, variant.language));
      // The account follows the system's scheme, so the emulated one decides the theme.
      const scheme = await page.evaluate(() =>
        matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
      );
      expect(scheme).toBe(variant.theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
      await expect(page.locator("html")).toHaveAttribute("lang", variant.language);
      await page.close();

      /** A context of its own beside the owner's, watched like it. */
      const other = async () => {
        const made = await browser.newContext({
          baseURL: baseUrl(),
          locale,
          viewport,
          colorScheme: variant.theme,
          reducedMotion: "reduce",
          ...device,
        });
        await consoleGuard.watch(made);
        await glitches.watch(made);
        return made;
      };
      const visitor = await other();
      const reader = await other();
      const { email, password } = extras.readers[variant.language];
      const first = await signedIn(reader, signIns, (tab) =>
        signIn(tab, email, password, variant.language),
      );
      await first.close();
      const logs = new Map(
        [context, visitor, reader].map((one) => [one, new RequestLog(one)] as const),
      );

      const pages: PageResult[] = [];
      for (const sweepPage of PAGES) {
        const from = Date.now();
        const path = sweepPage.path(world, extras);
        const where =
          sweepPage.signedOut === true ? visitor : sweepPage.as === "reader" ? reader : context;
        const requests = logs.get(where) ?? new RequestLog(where);
        let step = "a tab was opened";
        let log: PageLog | undefined;
        const look = async () => {
          step = "a tab was opened";
          log = undefined;
          const opened = await within(PAGE_LIMIT_MS, where.newPage());
          log = new PageLog(opened, requests);
          const at = (now: string) => {
            step = now;
          };
          return within(
            PAGE_LIMIT_MS,
            visit({ page: opened, path, at }, sweepPage, variant, world),
          );
        };
        const hung = (error: unknown) =>
          notOpened(error, step, log, {
            page: sweepPage.name,
            path,
            url: path,
            shot: `shots/${variantName(variant)}/${fileName(sweepPage.name)}.jpg`,
            ms: Date.now() - from,
          });
        const result = await lookAgain(
          look,
          hung,
          () => closePages(where),
          () => log?.cause ?? "browser",
        );
        await closePages(where);
        // What the pages wrote to the console, with the page that wrote it.
        for (const line of await consoleGuard.drain()) {
          result.findings.push(consoleFinding(line));
        }
        pages.push(result);
      }
      await visitor.close();
      await reader.close();

      const result: VariantResult = { variant, started, ended: Date.now(), signIns, pages };
      writeFileSync(
        join(SWEEP_DIR, "results", `${variantName(variant)}.json`),
        JSON.stringify(result),
      );
    });
  });
}

test.describe("the sweep itself", () => {
  test("says what this engine cannot tell", async ({ page, browser }) => {
    await page.goto("/login");
    const known = await page.evaluate(() => [...(PerformanceObserver.supportedEntryTypes ?? [])]);
    const missing = CHROMIUM_ONLY.map((one) => one.entryType).filter((one) => !known.includes(one));
    const limits = limitsOf(SWEEP_MODE.browser);
    expect(missing).toEqual(
      limits.flatMap((one) => (one.entryType === undefined ? [] : [one.entryType])),
    );
    const engine: EngineFile = { browser: SWEEP_MODE.browser, version: browser.version() };
    writeFileSync(join(SWEEP_DIR, "engine.json"), JSON.stringify(engine));
  });

  test("knows every route of the router", () => {
    const paths = knownAddresses();
    const unknown = appRoutes()
      .filter((route) => !route.redirectOnly)
      .filter((route) => !paths.some((path) => matchesRoute(route.pattern, path)))
      .map((route) => `${route.pattern} (${route.file})`);
    // A new route gets a page in sweep/pages.ts or more-pages.ts.
    expect(unknown).toEqual([]);
    expect(appRoutes().length).toBeGreaterThan(50);
    expect(appRoutes().map((route) => route.pattern)).toContain("/handbook/$page");
  });

  /**
   * Probes that each check can find something: a page gets one fault of every kind, and the
   * audit has to name them all.
   */
  test("each check catches its probe", async ({ page }) => {
    await signInOwner(page);
    await page.goto("/admin/org/members");
    await expect(page.locator("main h1").first()).toBeVisible();
    await page.evaluate(() => {
      const host = document.createElement("div");
      host.className = "sweep-probe";
      const add = <K extends keyof HTMLElementTagNameMap>(
        tag: K,
        style: Partial<CSSStyleDeclaration>,
        text = "",
        parent: Element = host,
      ) => {
        const element = document.createElement(tag);
        Object.assign(element.style, style);
        element.textContent = text;
        parent.append(element);
        return element;
      };
      const box = { border: "1px solid black", background: "white", padding: "0" };
      // Cut text without an ellipsis, and a label cut with one.
      add(
        "div",
        { width: "80px", overflow: "hidden", whiteSpace: "nowrap" },
        "Benachrichtigungsrichtlinien bearbeiten",
      );
      add(
        "h3",
        { width: "80px", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
        "Benachrichtigungsrichtlinien",
      );
      // Two buttons on top of each other.
      const stack = add("div", { position: "relative", height: "40px" });
      add(
        "button",
        { ...box, position: "absolute", left: "0", width: "120px", height: "32px" },
        "Speichern",
        stack,
      );
      add(
        "button",
        { ...box, position: "absolute", left: "60px", width: "120px", height: "32px" },
        "Verwerfen",
        stack,
      );
      // Two small targets side by side, without names.
      const tight = add("div", { display: "block" });
      add("button", { ...box, width: "16px", height: "16px", display: "inline-block" }, "", tight);
      add("button", { ...box, width: "16px", height: "16px", display: "inline-block" }, "", tight);
      // One row, two heights.
      const row = add("div", { display: "flex", gap: "8px", alignItems: "center" });
      add("button", { ...box, height: "32px", width: "90px" }, "Filter", row);
      add("button", { ...box, height: "40px", width: "90px" }, "Export", row);
      // Light grey on white.
      add("p", { color: "rgb(170, 170, 170)", background: "white" }, "Kaum zu lesen");
      // A current item framed in color.
      const current = add("div", { border: "2px solid orange", width: "120px" }, "Aktuell");
      current.setAttribute("aria-current", "page");
      // A control that shows no focus, and one with a colored ring.
      const blind = add(
        "button",
        { ...box, outline: "none", width: "90px", height: "32px" },
        "Ohne Ring",
      );
      blind.className = "probe-blind";
      const loud = add("button", { ...box, width: "90px", height: "32px" }, "Bunter Ring");
      loud.addEventListener("focus", () => {
        loud.style.outline = "2px solid rgb(0, 120, 255)";
      });
      // A ring that is there in name only: transparent.
      const unseen = add(
        "button",
        { ...box, outline: "none", width: "90px", height: "32px" },
        "Unsichtbarer Ring",
      );
      unseen.addEventListener("focus", () => {
        unseen.style.outline = "2px solid transparent";
      });
      // The row a control stands for draws the ring: that is one (the dashboard list).
      const line = add("li", { display: "block" });
      const inner = add("div", {}, "", add("div", {}, "", add("div", {}, "", line)));
      const link = add(
        "button",
        { ...box, outline: "none", width: "90px", height: "32px" },
        "Ring an der Zeile",
        inner,
      );
      link.className = "probe-row";
      link.addEventListener("focus", () => {
        line.style.outline = "2px solid rgb(60, 60, 60)";
      });
      // Faded as a whole: text and background fade together, the contrast between them drops.
      const faded = add("div", { opacity: "0.3", background: "white", width: "200px" });
      add("p", { color: "rgb(60, 60, 60)" }, "Verblasst", faded);
      document.querySelector("main")?.prepend(host);
    });
    const findings = [
      ...(await auditLayout(page, "probe", [])),
      ...(await auditFocus(page, "probe", [])),
    ].filter((finding) => finding.element.includes("sweep-probe"));
    const kinds = (check: string) =>
      findings.filter((finding) => finding.check === check).map((finding) => finding.kind);
    expect(kinds("clipped-text")).toContain("text cut off at the side without an ellipsis");
    expect(kinds("truncated")).toContain("label cut with an ellipsis, no title");
    expect(kinds("overlap").join()).toContain("overlaps");
    expect(kinds("target-size")).toContain("target under 24 px with another target next to it");
    expect(kinds("row-height")).toContain("controls of one row differ in height");
    expect(kinds("contrast")).toContain("text below 4.5:1");
    expect(kinds("name")).toContain("control without an accessible name");
    expect(kinds("state-frame")).toContain("selected or current state drawn with a colored border");
    expect(kinds("focus").filter((kind) => kind === "no visible keyboard focus")).toHaveLength(2);
    expect(
      findings.filter((finding) => finding.check === "contrast").map((finding) => finding.label),
    ).toEqual(expect.arrayContaining(["Kaum zu lesen", "Verblasst"]));
    expect(kinds("focus")).toContain("focus ring is not neutral");
    // Every check of the list has a probe above.
    expect(new Set(findings.map((finding) => finding.check))).toEqual(
      new Set(CHECKS.filter((check) => check !== "overflow")),
    );
  });
});
