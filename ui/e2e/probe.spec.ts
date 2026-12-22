import { mkdirSync, writeFileSync } from "node:fs";
import { OWNER } from "./support/api";
import { t } from "./support/i18n";
import { startEditing } from "./support/ui";
import { openAiProviders, openSignInProviders, openSourceDetails, openSourceList } from "./support/filled-lists";
import { CLOSE_LABELS, judgeGlitches, measureGlitches, WRAP_MAX_ITEMS, WRAP_MIN_WIDTH, WRAP_SHORT_LABEL } from "./support/glitch-rules";
import { fixGuardClock } from "./support/guard-clock";
import { settle } from "./support/guard-pages";
import { readRouteSeed } from "./support/routeSeed";
import { signIn, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";
const OUT = process.env.PROBE_OUT ?? "e2e/.output/probe";
const WIDTHS = [900, 1280, 1366, 1440, 1500, 1600, 1920, 2560];
test.use({ reducedMotion: "reduce", guardServer: true });
test.beforeEach(async ({ context }) => { await fixGuardClock(context); });
const filled = [
  ["f-signin", openSignInProviders], ["f-ai", openAiProviders], ["f-sources", openSourceList], ["f-details", openSourceDetails],
] as const;
for (const language of ["en", "de"] as const) {
  test.describe(language, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-GB" });
    const all: { name: string; open: (p: any, w: any, l: any, x: any) => Promise<void>; shoot: boolean }[] = [
      ...filled.map(([name, open]) => ({ name, open: open as any, shoot: true })),
      { name: "s-passkeys", shoot: true, open: async (page: any, _w: any, l: any) => {
        await page.route(/\/api\/me\/security$/, async (route: any) => {
          const r = await route.fetch(); const b = await r.json();
          b.passkeys = [{ id: "a", name: "Notebook Büro (Windows Hello)", createdAt: Date.now() - 9e9, lastUsedAt: Date.now() - 9e7 }, { id: "b", name: "YubiKey 5C", createdAt: Date.now() - 8e9, lastUsedAt: null }];
          return route.fulfill({ json: b });
        });
        await page.goto("/account/security"); await page.getByText("YubiKey 5C").first().waitFor();
      } },
      { name: "s-variables", shoot: true, open: async (page: any, w: any, l: any) => {
        await page.goto(`/dashboards/${w.dashboardId}/settings`);
        await page.getByRole("link", { name: t("dashboards.settingsPage.section.variables", {}, l) }).click();
        await page.locator(".settings__variables").waitFor();
        await page.getByRole("button", { name: t("dashboards.variables.add", {}, l) }).click();
      } },
      { name: "s-add", shoot: true, open: async (page: any, w: any, l: any) => {
        await page.goto(`/dashboards/${w.dashboardId}`); await startEditing(page, l);
        await page.getByRole("button", { name: t("toolbar.add", {}, l), exact: true }).first().click();
        await page.locator(".dash-add__tile").first().waitFor();
        await page.waitForTimeout(500); mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: `${OUT}/${l}-add-pane.png` });
      } },
      ...SWEEP_PAGES.filter((o) => o.signedOut !== true).map((one) => ({
        name: one.name, shoot: /^(account|ask|dashboard settings|reports|trace waterfall|trace dashboard)$/.test(one.name),
        open: async (page: any, world: any, l: any, extras: any) => {
          await one.prepare?.(page, world); await page.goto(one.path(world, extras)); await one.ready(page, world, l);
        } })),
    ];
    for (const one of all) {
      test(`probe ${one.name}`, async ({ page, consoleGuard }) => {
        consoleGuard.allow(/.*/);
        test.setTimeout(180_000);
        const { world, extras } = readRouteSeed();
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.route(/\/api\/me\/preferences$/, async (route) => {
          if (route.request().method() !== "GET") return route.fallback();
          const answer = await route.fetch();
          return route.fulfill({ json: { ...((await answer.json()) as object), language } });
        });
        await signIn(page, OWNER.email, OWNER.password, language);
        await one.open(page, world, language, extras);
        mkdirSync(OUT, { recursive: true });
        const rows: unknown[] = [];
        const slug = one.name.replace(/[^a-z0-9]+/gi, "-");
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          await settle(page);
          const found = judgeGlitches(await page.evaluate(measureGlitches, { width, closeLabels: CLOSE_LABELS, volatile: ".help-tip", wrapMinWidth: WRAP_MIN_WIDTH, wrapMaxItems: WRAP_MAX_ITEMS, wrapShortLabel: WRAP_SHORT_LABEL }));
          const tables = await page.evaluate(() => [...document.querySelectorAll("table")].flatMap((table) => {
            const action = table.querySelector("tbody td:last-child :is(button, a)");
            let up = table.parentElement;
            while (up !== null && getComputedStyle(up).overflowX === "visible") up = up.parentElement;
            return [{ table: table.className, actions: action !== null, frame: up?.className ?? "", client: up?.clientWidth, over: up === null ? 0 : up.scrollWidth - up.clientWidth }];
          }));
          rows.push({ width, tables, cut: found.filter((f) => f.rule === "action-cut").map((f) => `${f.element}: ${f.detail}`), other: found.filter((f) => f.rule !== "action-cut").map((f) => `${f.rule} ${f.element}: ${f.detail}`) });
          if ((one.shoot && width >= 1280 && width <= 1920 && width !== 1500) || found.some((f) => f.rule === "action-cut")) await page.screenshot({ path: `${OUT}/${language}-${slug}-${width}.png` });
        }
        writeFileSync(`${OUT}/${language}-${slug}.json`, JSON.stringify(rows));
      });
    }
  });
}
