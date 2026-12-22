import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { quietNetwork } from "./support/guard-pages";
import { expect, signInOwner, test } from "./support/test";

/**
 * A tab opened before an update keeps working (TG-6 in docs/quality/ui/test-gaps-2026-12-15.md).
 * The server serves the app's files under /assets/ by content hash and drops the old ones with a
 * release, so a tab still running the old build asks for parts that are gone (404) as soon as it
 * opens a page whose part it has not loaded yet. Each case here opens a page, then answers 404
 * for every file under /assets/ the page has not loaded (the release swap), and goes on to another
 * page in the app. Within 10 s the page has to show the new page (a reload loads the new build:
 * from the first new document on, every file is there again), or a message whose button then
 * leads to the new page within 10 s; never an empty page, never the old page frozen.
 *
 * A case that does not hold yet is listed in stale-chunk.known.json with its reason: it then has
 * to show exactly that failure, and once it holds the test fails until the entry is removed, so the
 * list only shrinks.
 */

interface KnownCase {
  case: string;
  reason: string;
}

const LIST = "stale-chunk.known.json";
const KNOWN = JSON.parse(readFileSync(join(import.meta.dirname, LIST), "utf8")) as KnownCase[];

// On the guard server (support/guard-server.ts), so the pages it opens hold the same in every run.
test.use({ guardServer: true });

/** How long the page has to show the new page or the way out. */
const RECOVER_MS = 10_000;

interface Case {
  name: string;
  from: string;
  /** The link to follow, by the end of its address. */
  to: string;
  /** Only stylesheets are gone (Vite preloads a part's CSS first, and fails on it first). */
  cssOnly?: boolean;
}

const CASES: readonly Case[] = [
  { name: "Verwaltung section", from: "/admin/server/general", to: "/admin/server/backups" },
  { name: "Konto section", from: "/account/profile", to: "/account/shares" },
  { name: "main navigation", from: "/admin/server/general", to: "/alerting" },
  {
    name: "main navigation, stylesheets only",
    from: "/admin/server/general",
    to: "/alerting",
    cssOnly: true,
  },
];

test("every known stale-chunk case is a case this spec runs @smoke", () => {
  const names = new Set(CASES.map((one) => one.name));
  const strays = KNOWN.filter((entry) => !names.has(entry.case) || entry.reason.trim() === "");
  expect(strays, `entries in ${LIST} without a case or a reason`).toEqual([]);
});

/** What the page shows: the new page, a way out, or nothing useful. */
async function outcome(page: Page, target: string, before: string): Promise<string> {
  return page.evaluate(
    ({ target, before }) => {
      const visible = (element: Element | null) => {
        if (element === null) return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && element.checkVisibility();
      };
      // A message with a button: the error page or a reload notice.
      const alert = [...document.querySelectorAll('[role="alert"]')].find(
        (element) => visible(element) && element.querySelector("button, a[href]") !== null,
      );
      if (alert !== undefined) {
        return "recovery";
      }
      const main = document.querySelector("main");
      // A page whose body is still a piece on its way (a settings section) is not shown yet:
      // its title stands before the body has arrived or failed.
      if (main !== null && [...main.querySelectorAll(".loading")].some(visible)) {
        return "loading";
      }
      const heading =
        document.querySelector("#settings-section-title") ?? document.querySelector("main h1");
      const title = (heading?.textContent ?? "").trim();
      if (location.pathname.endsWith(target) && visible(heading) && title !== before) {
        return "page";
      }
      const scope = main ?? document.body;
      // biome-ignore lint/performance/useDomNodeTextContent: hidden text does not count as shown
      if (scope.innerText.trim() === "") {
        return main === null ? "blank page" : "blank main";
      }
      return location.pathname.endsWith(target)
        ? "new address, page not shown"
        : "old page, did not go on";
    },
    { target, before },
  );
}

for (const one of CASES) {
  test(`stale chunk: ${one.name} shows the page or a way out @smoke`, async ({
    page,
    consoleGuard,
    glitches,
  }) => {
    // The misses are what this test provokes: the browser logs each 404 and the failed import.
    consoleGuard.allow(/status of 404.*\/assets\//);
    consoleGuard.allow(/Failed to load resource.*\/assets\//);
    consoleGuard.allow(/dynamically imported module|Unable to preload|error loading dynamically/);
    // A piece of the page (a section's body) that cannot be imported falls back in its place;
    // React reports the error its boundary caught (components/LazyPiece.tsx).
    consoleGuard.allow(/^error: PieceLoadError: a lazily loaded piece could not be imported\n/);
    glitches.allow("chunk-load-failed", /\/assets\/|preload|dynamically imported/, "provoked");

    await page.setViewportSize({ width: 1280, height: 900 });
    await signInOwner(page, "en");
    await page.goto(one.from);
    const heading = page.locator("#settings-section-title");
    await expect(heading).toBeVisible();
    await quietNetwork(page);
    const before = ((await heading.textContent()) ?? "").trim();

    // The release swap: what this document loaded stays, the rest is gone, until a new document
    // (a reload) loads the new build.
    const loaded = new Set(
      await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .map((entry) => new URL(entry.name).pathname)
          .filter((path) => path.includes("/assets/")),
      ),
    );
    let swapped = false;
    let blocked = 0;
    page.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        swapped = true;
      }
    });
    await page.route(/\/assets\//, async (route) => {
      const path = new URL(route.request().url()).pathname;
      const gone = !swapped && !loaded.has(path) && (!one.cssOnly || path.endsWith(".css"));
      if (!gone) {
        return route.fallback();
      }
      blocked += 1;
      return route.fulfill({ status: 404, contentType: "text/plain", body: "Not Found" });
    });

    await page.locator(`a[href$="${one.to}"]:visible`).first().click();
    const settle = async (done: string[]) => {
      let last = "";
      const deadline = Date.now() + RECOVER_MS;
      while (Date.now() < deadline) {
        last = await outcome(page, one.to, before).catch(() => "reloading");
        if (done.includes(last)) {
          break;
        }
        await page.waitForTimeout(250);
      }
      return last;
    };
    let seen = await settle(["page", "recovery"]);
    // A way out has to lead out: its button brings the new page (a reload loads the new build).
    if (seen === "recovery") {
      await page.locator('[role="alert"]').locator("button, a[href]").first().click();
      const after = await settle(["page"]);
      seen = after === "page" ? "recovery, then the page" : `recovery, then ${after}`;
    }

    // The case has to meet a missing part, or it proves nothing.
    expect(blocked, `no file under /assets/ was missing on the way to ${one.to}`).toBeGreaterThan(
      0,
    );
    const holds = seen === "page" || seen === "recovery, then the page";
    const known = KNOWN.find((entry) => entry.case === one.name);
    test.info().annotations.push({
      type: "stale chunk",
      description: `${seen}; ${blocked} file(s) missing; reloaded: ${swapped}`,
    });
    if (known === undefined) {
      expect(seen, "the page after a stale chunk").toMatch(/^(page|recovery, then the page)$/);
    } else {
      expect(
        holds,
        `"${one.name}" holds now (${seen}): remove it from e2e/${LIST} (${known.reason})`,
      ).toBe(false);
    }
  });
}
