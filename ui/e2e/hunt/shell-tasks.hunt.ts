import type { Page } from "@playwright/test";
import { Api, OWNER, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInByRequest, test } from "../support/test";
import { path, person } from "./shell-kit";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/.*/));

const focusName = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    return a === null || a === document.body
      ? "body"
      : `${a.tagName}.${a.className} ${(a.getAttribute("aria-label") ?? a.textContent ?? "").trim().slice(0, 40)}`;
  });

const TEN = [
  "/dashboards",
  "/data-sources",
  "/reports",
  "/alerting",
  "/explore/saved",
  "/admin/org/members",
  "/admin/org/audit",
  "/admin/server/general",
  "/account/profile",
  "/admin/org/roles",
];

test("SHELL-30 back and forward through ten pages shows each one again", async ({ page }) => {
  await signInByRequest(page, OWNER.email, OWNER.password);
  await page.goto("/");
  const titles: string[] = [];
  const heading = page.locator("main h1").first();
  for (const to of TEN) {
    // A move inside the app, as a link does it.
    const link = page.locator(`a[href="${to}"]:visible`).first();
    if (await link.count()) {
      await link.click();
    } else {
      await page.goto(to);
    }
    await expect.poll(() => path(page)).toContain(to);
    await expect(heading).toBeVisible();
    await page.waitForTimeout(600);
    titles.push((await heading.innerText()).trim());
  }
  const wrong: string[] = [];
  const check = async (index: number, way: string) => {
    await page.waitForTimeout(1_200);
    const now = `${path(page)} ${(await heading.innerText().catch(() => "(none)")).trim()}`;
    if (now !== `${TEN[index]} ${titles[index]}`) {
      wrong.push(`${way} ${index}: ${now} instead of ${TEN[index]} ${titles[index]}`);
    }
  };
  for (let i = TEN.length - 2; i >= 0; i -= 1) {
    await page.goBack();
    await check(i, "back");
  }
  for (let i = 1; i < TEN.length; i += 1) {
    await page.goForward();
    await check(i, "forward");
  }
  expect(wrong, titles.join(", ")).toEqual([]);
});

test("SHELL-31 Back comes to the place in the list the person left", async ({ page }) => {
  const owner = await Api.owner();
  const model = (title: string) => ({ schemaVersion: 1, title, variables: [], panels: [] });
  for (let i = 0; i < 40; i += 1) {
    await owner.createDashboard(model(unique(`Rolle ${i}`)));
  }
  await owner.dispose();
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  const rows = page.locator("main table tbody tr");
  await expect.poll(() => rows.count()).toBeGreaterThan(20);
  const target = rows.nth(18).getByRole("link").first();
  await target.scrollIntoViewIfNeeded();
  const top = () =>
    page.evaluate(() =>
      Math.max(
        window.scrollY,
        ...[...document.querySelectorAll("main, main *")].map((e) => e.scrollTop),
        document.querySelector("main")?.parentElement?.scrollTop ?? 0,
      ),
    );
  const before = await top();
  await target.click();
  await expect(page).toHaveURL(/\/dashboards\/.+/);
  await page.waitForTimeout(1_500);
  await page.goBack();
  await expect.poll(() => rows.count()).toBeGreaterThan(18);
  await page.waitForTimeout(1_500);
  const after = await top();
  expect(before, "control: the list was scrolled").toBeGreaterThan(50);
  expect(Math.abs(after - before), `was at ${before}, now at ${after}`).toBeLessThan(60);
});

async function posts(page: Page, act: () => Promise<void>): Promise<string[]> {
  const sent: string[] = [];
  const note = (r: import("@playwright/test").Request) => {
    if (r.method() === "POST" && !/preview|search|query|view/.test(r.url())) {
      sent.push(new URL(r.url()).pathname);
    }
  };
  page.on("request", note);
  await act();
  await page.waitForTimeout(2_500);
  page.off("request", note);
  return sent;
}

test("SHELL-32 a double click or Enter twice on a submit makes one thing", async ({ page }) => {
  const me = await person("admin");
  await signInByRequest(page, me.email, me.password);
  await page.route("**/api/**", async (route) => {
    if (route.request().method() === "POST") {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return route.fallback();
  });
  const seen: Record<string, string[]> = {};
  await page.goto("/dashboards");
  await page.getByRole("button", { name: t("dashboards.folders.new") }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel(t("dashboards.folders.name"), { exact: true }).fill(unique("Doppelt"));
  seen.folder = await posts(page, () =>
    dialog.getByRole("button", { name: t("dashboards.folders.save"), exact: true }).dblclick(),
  );
  await page.goto("/admin/org/teams");
  await page.getByRole("button", { name: t("admin.teams.create") }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").first().fill(unique("Team"));
  seen.team = await posts(page, async () => {
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
  });
  await page.goto("/dashboards?create=dashboard");
  await page.waitForTimeout(1_500);
  dialog = page.getByRole("dialog");
  if (await dialog.isVisible()) {
    await dialog.getByRole("textbox").first().fill(unique("Neu"));
    seen.dashboard = await posts(page, () =>
      dialog.getByRole("button", { name: t("dashboards.new.create"), exact: true }).dblclick(),
    );
  }
  expect(
    Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.length])),
    JSON.stringify(seen),
  ).toEqual(Object.fromEntries(Object.keys(seen).map((k) => [k, 1])));
});

test("SHELL-33 Escape closes one layer at a time and gives the focus back", async ({ page }) => {
  const me = await person("admin");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  const opener = page.getByRole("button", { name: t("dashboards.folders.new") });
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: t("dashboards.folders.newTitle") });
  await expect(dialog).toBeVisible();
  const select = dialog.locator('[role="combobox"]').first();
  const log: string[] = [];
  if (await select.count()) {
    await select.focus();
    await page.keyboard.press("ArrowDown");
    log.push(`open ${await select.getAttribute("aria-expanded")}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    log.push(`dialog ${await dialog.isVisible()} list ${await select.getAttribute("aria-expanded")}`);
    log.push(`focus on select ${await select.evaluate((e) => e === document.activeElement)}`);
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  log.push(`dialog ${await dialog.isVisible()}`);
  log.push(`focus on opener ${await opener.evaluate((e) => e === document.activeElement)}`);
  expect(log).toEqual([
    "open true",
    "dialog true list false",
    "focus on select true",
    "dialog false",
    "focus on opener true",
  ]);
  // The account menu: first and last entry, typing to find, Escape.
  const account = page.getByRole("button", { name: t("userMenu.label") });
  await account.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("End");
  const end = await focusName(page);
  await page.keyboard.press("Home");
  const home = await focusName(page);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  expect(end).not.toBe(home);
  expect(await account.evaluate((e) => e === document.activeElement)).toBe(true);
});

for (const [width, height] of [
  [320, 568],
  [640, 400],
] as const) {
  test(`SHELL-34 no page is wider than a window of ${width} px`, async ({ page, world }) => {
    test.setTimeout(240_000);
    await signInByRequest(page, OWNER.email, OWNER.password);
    await page.setViewportSize({ width, height });
    const wide: string[] = [];
    for (const to of [
      "/",
      ...TEN,
      `/dashboards/${world.dashboardId}`,
      "/explore",
      "/account",
      "/handbook",
      "/data-sources/new",
      "/reports/new",
      "/alerting/rules/new",
      "/dashboards/library",
      "/dashboards/playlists",
      "/admin/org/teams",
      "/admin/server/network",
    ]) {
      await page.goto(to);
      await page.waitForTimeout(1_500);
      const over = await page.evaluate(() => {
        const root = document.scrollingElement ?? document.documentElement;
        const main = document.querySelector("main");
        const out = [];
        if (root.scrollWidth > window.innerWidth + 1) out.push(`page ${root.scrollWidth}`);
        if (main !== null && main.scrollWidth > main.clientWidth + 1) {
          out.push(`main ${main.scrollWidth} in ${main.clientWidth}`);
        }
        return out.join(", ");
      });
      if (over !== "") {
        wide.push(`${to}: ${over}`);
        await page.screenshot({
          path: test.info().outputPath(`w${width}${to.replace(/\W+/g, "-").slice(0, 40)}.png`),
        });
      }
    }
    expect(wide).toEqual([]);
  });
}

test("SHELL-35 every main page opens when the browser refuses storage", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException("refused", "SecurityError");
        },
      });
    }
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`${path(page)}: ${error.message}`));
  await signInByRequest(page, OWNER.email, OWNER.password);
  const empty: string[] = [];
  for (const to of ["/", ...TEN, "/explore", "/handbook", "/reports/new", "/alerting/rules/new"]) {
    await page.goto(to);
    await page.waitForTimeout(1_500);
    if (!(await page.locator("main h1").first().isVisible())) {
      empty.push(to);
      await page.screenshot({
        path: test.info().outputPath(`${to.replace(/\W+/g, "-")}.png`),
      });
    }
  }
  expect({ empty, errors }).toEqual({ empty: [], errors: [] });
});

for (const seed of [11, 29, 47]) {
  test(`SHELL-36 random steps with seed ${seed} keep the app whole`, async ({ page }) => {
    test.setTimeout(240_000);
    let state = seed;
    const random = () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const errors: string[] = [];
    const log: string[] = [];
    page.on("pageerror", (error) => errors.push(`${path(page)}: ${error.message}`));
    await signInByRequest(page, OWNER.email, OWNER.password);
    await page.goto("/dashboards");
    const steps: Record<string, () => Promise<unknown>> = {
      link: async () => {
        const links = page.locator("nav a:visible, main a[href^='/']:visible");
        const n = await links.count();
        if (n > 0) await links.nth(Math.floor(random() * n)).click({ timeout: 3_000 });
      },
      back: () => page.goBack({ timeout: 5_000 }),
      forward: () => page.goForward({ timeout: 5_000 }),
      search: async () => {
        await page.keyboard.press("ControlOrMeta+K");
        await page.waitForTimeout(200);
        await page.keyboard.type(pick(["da", "team", "zz", "über"]));
        await page.waitForTimeout(400);
        await page.keyboard.press("Escape");
      },
      account: async () => {
        await page.getByRole("button", { name: t("userMenu.label") }).click({ timeout: 3_000 });
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Escape");
      },
      sidebar: () => page.keyboard.press("ControlOrMeta+B"),
      help: async () => {
        await page.keyboard.press("?");
        await page.waitForTimeout(300);
        await page.keyboard.press("Escape");
      },
      resize: () =>
        page.setViewportSize({ width: pick([390, 800, 1280, 1600]), height: pick([600, 900]) }),
      fast: async () => {
        for (let i = 0; i < 3; i += 1) {
          const links = page.locator("nav a:visible");
          const n = await links.count();
          if (n > 0) {
            await links.nth(Math.floor(random() * n)).click({ timeout: 3_000, noWaitAfter: true });
          }
        }
      },
    };
    for (let i = 0; i < 70; i += 1) {
      const name = pick(Object.keys(steps));
      log.push(`${name}@${path(page)}`);
      await steps[name]?.().catch((e: Error) => log.push(`(${e.message.split("\n")[0]})`));
      await page.waitForTimeout(350);
      const broken = await page.getByText(/could not load$/).count();
      if (broken > 0 || errors.length > 0) break;
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: test.info().outputPath("end.png") });
    const end = {
      errors,
      broken: await page.getByText(/could not load$/).count(),
      layers: await page.locator('[role="menu"]:visible, .palette__backdrop, .dialog-backdrop').count(),
      heading: await page.locator("main h1, main h2").first().isVisible(),
    };
    expect(end, `${log.slice(-14).join(" > ")} at ${path(page)}`).toEqual({
      errors: [],
      broken: 0,
      layers: 0,
      heading: true,
    });
  });
}
