import { type Page, test } from "@playwright/test";
import { FAR, measure, PHONE } from "./probe";
import { readSeed } from "./seed";
import { attempt, elements, load, open, rest, took } from "./stage";

const COLD = Number(process.env.SNAPPY_COLD ?? 7);
const ROUNDS = Number(process.env.SNAPPY_ROUNDS ?? 16);

interface Stop {
  name: string;
  path: string;
  /** The page whose link leads there; the sidebar when left out. */
  from?: string;
  /** What only this page shows, where the count of elements alone could be the page before. */
  css?: string;
}

const MAIN: readonly Stop[] = [
  { name: "Dashboards", path: "/dashboards" },
  { name: "Explore", path: "/explore" },
  { name: "Saved analyses", path: "/explore/saved", from: "/explore" },
  { name: "Alerting", path: "/alerting" },
  { name: "Reports", path: "/reports" },
  { name: "Data sources", path: "/data-sources" },
  { name: "Administration", path: "/admin" },
  { name: "Account", path: "/account" },
  { name: "Start", path: "/" },
];
/** The administration opens on the members; on a phone it shows the list of its sections. */
const SECTIONS = PHONE ? "/admin" : "/admin/org/teams";

const INNER: readonly Stop[] = [
  { name: "Admin: members", path: "/admin/org/members", from: SECTIONS },
  { name: "Admin: teams", path: "/admin/org/teams", from: "/admin" },
  { name: "Admin: roles", path: "/admin/org/roles", from: "/admin" },
  { name: "Admin: audit log", path: "/admin/org/audit", from: "/admin" },
];

/** Shows the link to `path`: in the drawer on a phone, else where it stands. */
async function linkTo(page: Page, path: string) {
  const link = page.locator(`a[href="${path}"]`);
  // The drawer stays open when a step before failed, or its link led to the page shown already.
  if (PHONE && (await page.locator('.shell[data-drawer="open"]').count()) > 0) {
    await page.keyboard.press("Escape");
    await rest(page);
  }
  const shown = link.filter({ visible: true }).first();
  if ((await shown.count()) === 0 || PHONE) {
    const side = page.locator(`.shell__sidebar a[href="${path}"]`).first();
    if (PHONE && (await side.count()) > 0) {
      await page.locator(".top-bar__menu").click();
      await page.locator('.shell[data-drawer="open"]').waitFor();
      await page.waitForTimeout(400);
      return side;
    }
  }
  await shown.waitFor();
  return shown;
}

/** Pages like the administration lead on to their first section, so only the start is fixed. */
const target = ({ path, css }: Stop) => ({
  ...(path === "/admin" || path === "/account" ? {} : { path }),
  ...(css === undefined ? {} : { css }),
});

test("changing pages for the first time", async ({ browser }) => {
  const seed = readSeed();
  const stops: Stop[] = [
    ...MAIN.filter((stop) => stop.path !== "/"),
    ...(seed.ai ? [{ name: "Ask", path: "/ask" }] : []),
    {
      name: "Dashboard with 20 panels",
      path: `/dashboards/${seed.wideId}`,
      css: ".dash-grid .panel-card",
      from: "/dashboards",
    },
    ...INNER,
  ];
  for (const stop of stops) {
    await attempt("pages", `${stop.name} (first)`, async () => {
      // How much the page holds at rest, from a visit that is not counted.
      const probe = await open(browser, stop.path);
      await probe.waitForTimeout(800);
      const full = await elements(probe);
      await probe.context().close();
      // "rested": the page before was open for a while, so code loaded in idle time is there.
      for (const variant of ["cold", "hovered", "rested"]) {
        for (let round = 0; round < COLD; round++) {
          const page = await open(browser, stop.from ?? "/");
          const link = await linkTo(page, stop.path);
          if (variant === "hovered") {
            await link.hover();
            await page.waitForTimeout(600);
          }
          if (variant === "rested") await page.waitForTimeout(6_000);
          took(
            "pages",
            await measure(
              page,
              stop.name,
              { ...target(stop), elements: Math.floor(full * 0.9) },
              () => link.click(),
              { variant },
            ),
          );
          await page.context().close();
        }
      }
    });
  }
});

test("changing pages again", async ({ browser }) => {
  const seed = readSeed();
  const page = await open(browser, "/");
  const stops: Stop[] = [
    MAIN[0] as Stop,
    {
      name: "Dashboard with 20 panels",
      path: `/dashboards/${seed.wideId}`,
      css: ".dash-grid .panel-card",
    },
    ...MAIN.slice(1, 3),
    ...(seed.ai ? [{ name: "Ask", path: "/ask" }] : []),
    ...MAIN.slice(3, 7),
    ...INNER,
    ...MAIN.slice(7),
  ];
  const full = new Map<string, number>();
  const rounds = FAR ? 8 : ROUNDS;
  for (let round = -1; round < rounds; round++) {
    for (const stop of stops) {
      await attempt("pages", stop.name, async () => {
        if (PHONE && stop.from === "/admin" && new URL(page.url()).pathname !== "/admin") {
          await (await linkTo(page, "/admin")).click();
          await rest(page);
        }
        const link = await linkTo(page, stop.path);
        const sample = await measure(
          page,
          stop.name,
          { ...target(stop), elements: Math.floor((full.get(stop.name) ?? 6) * 0.9) },
          () => link.click(),
        );
        if (round >= 0) took("pages", sample);
        else {
          await rest(page);
          full.set(stop.name, await elements(page));
        }
      });
    }
  }
  await page.context().close();
});

test("the first load of the app", async ({ browser }) => {
  for (let round = 0; round < COLD; round++) {
    await attempt("pages", "First load", async () => {
      took("pages", await load(browser, "First load: sign-in page", "/login", true));
      took("pages", await load(browser, "First load: Start", "/", false));
      took(
        "pages",
        await load(browser, "First load: dashboard", `/dashboards/${readSeed().wideId}`, false),
      );
    });
  }
});
