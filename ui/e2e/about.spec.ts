import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { seriousViolations } from "./support/axe";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

// Über Kalzit (board About088) against the real server and the real bundle: the build the server
// reports and the update state for server admins only, this installation and the text for a bug
// report per role, the release notes folded, the license list the build wrote, the page at 1280
// and 360 px in light and dark, and the calcite crystal, which moves normally and holds still
// with reduced motion.

const CANVAS = ".about-crystal__canvas";
const CLIPBOARD = ["clipboard-read", "clipboard-write"];

/** A fingerprint of what the crystal's canvas shows right now, and whether it shows anything. */
async function picture(page: Page): Promise<{ drawn: boolean; data: string }> {
  return page.evaluate((selector) => {
    const canvas = document.querySelector<HTMLCanvasElement>(selector);
    if (canvas == null) {
      return { drawn: false, data: "" };
    }
    const blank = document.createElement("canvas");
    blank.width = canvas.width;
    blank.height = canvas.height;
    const data = canvas.toDataURL();
    return { drawn: data !== blank.toDataURL(), data };
  }, CANVAS);
}

/** The data directory of this run: it may never show on the page or in the copied text. */
function dataDir(): string {
  const dir = process.env.KALZIT_E2E_DATA_DIR ?? "";
  expect(dir).not.toBe("");
  return dir;
}

/** Clicks "Für Fehlerbericht kopieren" and answers what the clipboard got. */
async function copyReport(page: Page): Promise<string> {
  await page.getByRole("button", { name: t("settings.about.copy") }).click();
  await expect(page.getByText(t("settings.about.copied"))).toBeVisible();
  // The system clipboard on Windows hands lines back with CR LF; the page wrote LF.
  const text = await page.evaluate(() => navigator.clipboard.readText());
  return text.replaceAll("\r\n", "\n");
}

/** Nothing sticks out sideways: the page fits its window. */
async function fitsWidth(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [1280, 360]) {
    test.describe(`${width} px, ${colorScheme}`, () => {
      test.use({ colorScheme, viewport: { width, height: 800 } });

      test("a server admin sees the build, the update state and this installation, and copies them", {
        tag: "@smoke",
      }, async ({ page }) => {
        await page.context().grantPermissions(CLIPBOARD);
        await signInOwner(page, "en");
        await page.goto("/admin/server/about");
        await expect(
          page.getByRole("heading", { level: 1, name: t("settings.section.about.label") }),
        ).toBeVisible();
        await expect(page.getByText(t("settings.section.about.lead"))).toBeVisible();

        // Version and build in one line under the name, then the update state (D2, D3).
        await expect(page.locator(".about-id__version")).toHaveText(
          /^Version \d+\.\d+\.\d+\S* · build \S+ · built on \d{4}-\d{2}-\d{2}$/,
        );
        const update = page.getByRole("list", { name: t("settings.about.update.label") });
        await expect(update.locator(".about-update")).toBeVisible();
        await expect(
          update.getByRole("link", { name: t("settings.about.update.open") }),
        ).toHaveAttribute("href", "/admin/server/updates");

        const install = page.getByRole("region", { name: t("settings.about.installation") });
        for (const row of ["server", "database", "dataDir", "browser", "interface"] as const) {
          await expect(
            install.getByRole("heading", { name: t(`settings.about.${row}`), exact: true }),
          ).toBeVisible();
        }
        await expect(install.getByText(/^(SQLite|PostgreSQL)$/)).toBeVisible();

        // The section list holds the page for a server admin, on a wide screen.
        if (width === 1280) {
          const nav = page.getByRole("navigation", { name: t("settings.frame.adminNav") });
          await expect(
            nav.getByRole("link", { name: t("settings.section.about.label") }),
          ).toHaveAttribute("aria-current", "page");
        }

        const text = await copyReport(page);
        const lines = text.split("\n");
        expect(lines[0]).toMatch(/^Kalzit \d+\.\d+\.\d+\S* \(build \S+, \d{4}-\d{2}-\d{2}\)$/);
        expect(lines[1]).toMatch(/^Server: (Windows|Linux|macOS) \S+, (SQLite|PostgreSQL)$/);
        expect(lines[2]).toMatch(
          /^Data folder: (default location|set in kalzit\.toml|from the environment)$/,
        );
        expect(lines[3]).toMatch(/^Updates: /);
        expect(lines[4]).toMatch(/^Browser: Chrome \d+ on (Windows|Linux|macOS)$/);
        expect(lines[6]).toBe(`Interface: en, theme ${colorScheme}, window ${width} x 800`);
        expect(lines[7]).toBe("Page: /admin/server/about");
        expect(lines).toHaveLength(8);
        // The preview shows the same text; neither holds the data directory or the host.
        await page.getByText(t("settings.about.preview"), { exact: true }).click();
        await expect(page.locator(".about-preview__text")).toHaveText(text);
        const host = new URL(page.url()).host;
        for (const secret of [dataDir(), host]) {
          expect(text).not.toContain(secret);
          expect(await page.locator("body").textContent()).not.toContain(secret);
        }

        await fitsWidth(page);
        expect(await seriousViolations(page)).toEqual([]);
      });

      test("a viewer sees the version and date only, without the section list", async ({
        pageAs,
      }) => {
        const api = await Api.owner();
        const viewer = await api.createMember(unique("Vera About"), "viewer");
        await api.dispose();
        const page = await pageAs(viewer.email, viewer.password, {
          colorScheme,
          viewport: { width, height: 800 },
          permissions: CLIPBOARD,
        });
        // From Help, as a viewer reaches it (D1): the page alone, named only by itself. On a
        // narrow screen Help's entries are in the account menu (board MobileNav, 3).
        await page.goto("/");
        const bar = page.locator(".top-bar");
        await bar
          .getByRole("button", { name: t(width < 768 ? "userMenu.label" : "shell.top.help") })
          .click();
        await page.getByRole("menuitem", { name: t("settings.section.about.label") }).click();
        await expect(page).toHaveURL(/\/admin\/server\/about$/);
        await expect(
          page.getByRole("heading", { level: 1, name: t("settings.section.about.label") }),
        ).toBeVisible();
        await expect(page.locator(".about-id__version")).toHaveText(
          /^Version \d+\.\d+\.\d+\S* · built on \d{4}-\d{2}-\d{2}$/,
        );
        await expect(
          page.getByRole("navigation", { name: t("settings.frame.adminNav") }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("list", { name: t("settings.about.update.label") }),
        ).toHaveCount(0);
        const install = page.getByRole("region", { name: t("settings.about.installation") });
        await expect(install.getByText(t("settings.about.adminsOnly"))).toBeVisible();
        for (const row of ["server", "database", "dataDir"] as const) {
          await expect(
            install.getByRole("heading", { name: t(`settings.about.${row}`), exact: true }),
          ).toHaveCount(0);
        }

        const text = await copyReport(page);
        const lines = text.split("\n");
        expect(lines[0]).toMatch(/^Kalzit \d+\.\d+\.\d+\S* \(\d{4}-\d{2}-\d{2}\)$/);
        expect(lines[1]).toMatch(/^Browser: /);
        expect(lines[3]).toBe(`Interface: en, theme ${colorScheme}, window ${width} x 800`);
        expect(lines[4]).toBe("Page: /admin/server/about");
        expect(lines).toHaveLength(5);
        expect(text).not.toMatch(/build|Server:|Data folder|Updates:/);
        expect(text).not.toContain(dataDir());

        await fitsWidth(page);
        expect(await seriousViolations(page)).toEqual([]);
      });
    });
  }
}

test("the license list the build wrote, searched and paged, and the shipped texts", async ({
  page,
}) => {
  await signInOwner(page, "en");
  await page.goto("/admin/server/about");
  const license = page.getByRole("region", { name: t("settings.about.license") });
  await expect(license.getByText(t("settings.about.licenseName"))).toBeVisible();

  // Folded with the count of packages; open with search, table and pages of 25 (D7).
  const third = license.locator("details", { hasText: t("settings.about.thirdParty") });
  await expect(third).not.toHaveAttribute("open", "");
  await third.locator("summary").click();
  const table = third.getByRole("table", { name: t("settings.about.licenseList") });
  await expect(table.getByRole("row")).toHaveCount(26);
  await expect(
    third.getByRole("navigation", { name: t("settings.about.licenseList") }),
  ).toBeVisible();
  await third.getByRole("searchbox", { name: t("settings.about.licenseSearch") }).fill("axum");
  await expect(table.getByRole("cell", { name: "axum", exact: true })).toBeVisible();
  await third.getByRole("searchbox", { name: t("settings.about.licenseSearch") }).fill("react");
  await expect(table.getByRole("cell", { name: "react", exact: true })).toBeVisible();
  await expect(table.getByRole("cell", { name: "axum", exact: true })).toHaveCount(0);
  expect(await seriousViolations(page)).toEqual([]);

  // The license texts the build wrote are served, as UTF-8 text, and the page links them.
  const notices = await page.request.get("/THIRD-PARTY-NOTICES.txt");
  expect(notices.ok()).toBe(true);
  expect(notices.headers()["content-type"]).toBe("text/plain; charset=utf-8");
  const text = await notices.text();
  expect(text).toContain("axum");
  expect(text).toContain("Permission is hereby granted");
  await expect(
    page.getByRole("link", { name: new RegExp(`^${t("settings.about.notices")}`) }),
  ).toHaveAttribute("href", "/THIRD-PARTY-NOTICES.txt");
});

/** The release of this build, as server/Cargo.toml has it, without a pre-release suffix. */
const VERSION = (
  /^version = "([^"]+)"$/m.exec(
    readFileSync(new URL("../../server/Cargo.toml", import.meta.url), "utf8"),
  )?.[1] ?? ""
).replace(/[-+].*$/, "");

test("shows this version's lead open and the rest folded, from the bundle", async ({ page }) => {
  // Nothing of the notes comes from outside Kalzit.
  const outside: string[] = [];
  page.on("request", (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (/^https?:$/.test(protocol) && !["127.0.0.1", "localhost", "[::1]"].includes(hostname)) {
      outside.push(request.url());
    }
  });
  await signInOwner(page, "en");
  await page.goto("/admin/server/about");
  const card = page.getByRole("region", { name: t("settings.about.releaseNotes") });
  const current = card.getByRole("region", {
    name: `${t("handbook.releaseNotes.version", { version: VERSION })} ${t("handbook.releaseNotes.thisVersion")}`,
  });
  await expect(current).toBeVisible();
  await expect(current.locator('[lang="en"]').first()).toBeVisible();
  // "Improved" and "Fixed" are folded under their count (D4).
  const sections = current.locator("details");
  await expect(sections.first()).toBeVisible();
  for (const summary of await current.locator("summary").allTextContents()) {
    expect(summary).toMatch(/^(Improved|Fixed) \d+ items?$/);
  }
  await expect(card.getByText(/Checklist for Windows/)).toHaveCount(0);
  await sections.first().locator("summary").click();
  await expect(sections.first().locator("li").first()).toBeVisible();

  // An earlier version is closed until it is opened.
  const earlier = card.getByRole("region", { name: t("handbook.releaseNotes.earlier") });
  const older = earlier.locator("details").first();
  await expect(older).not.toHaveAttribute("open", "");
  await older.locator("summary").first().click();
  await expect(older.locator("summary", { hasText: /^(Improved|Fixed) / }).first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  expect(outside).toEqual([]);
});

async function openCrystal(page: Page) {
  await signInOwner(page, "en");
  await page.goto("/admin/server/about");
  await expect(page.locator(CANVAS)).toBeVisible();
  await expect.poll(async () => (await picture(page)).drawn).toBe(true);
}

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the crystal turns and the beam travels", async ({ page }) => {
    await openCrystal(page);
    const first = (await picture(page)).data;
    await expect.poll(async () => (await picture(page)).data, { timeout: 8000 }).not.toBe(first);
  });

  test("the crystal stops while it is out of view", async ({ page }) => {
    await openCrystal(page);
    // Hidden by scrolling it out of view: no frames are drawn until it returns.
    await page.evaluate(() => {
      const spacer = document.createElement("div");
      spacer.style.height = "4000px";
      spacer.id = "e2e-spacer";
      document.querySelector(".about-foot")?.before(spacer);
    });
    await page.locator(".about-foot").scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    const away = (await picture(page)).data;
    await page.waitForTimeout(1500);
    expect((await picture(page)).data).toBe(away);
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the crystal shows one still picture", async ({ page }) => {
    await openCrystal(page);
    const first = (await picture(page)).data;
    await page.waitForTimeout(2000);
    expect((await picture(page)).data).toBe(first);
  });
});
