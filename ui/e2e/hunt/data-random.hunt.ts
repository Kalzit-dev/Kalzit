import type { Page } from "@playwright/test";
import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import {
  analysisModel,
  editor,
  heading,
  marker,
  openSaved,
  result,
  runButton,
  sourceSelect,
  twoSources,
  write,
} from "./data-help";

test.use({ sentinels: false });
test.setTimeout(400_000);

/** The same numbers for the same seed (mulberry32). */
function numbers(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const base = Number(process.env.HUNT_SEED ?? 4100);

for (let n = 0; n < 8; n += 1) {
  const seed = base + n;
  test(`DATA-R random steps in Explore, seed ${seed}`, async ({ page, consoleGuard }) => {
    const next = numbers(seed);
    const delays = numbers(seed + 100_000);
    const pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)] as T;
    const owner = await Api.owner();
    const { a, b } = await twoSources(owner);
    const saved: { id: string; title: string }[] = [];
    for (const [index, source] of [a, b, a].entries()) {
      const title = unique(`Hunt random ${index}`);
      saved.push({
        title,
        id: await owner.createAnalysis(
          analysisModel(title, source.id, marker(`stored-${index}-${seed}`)),
        ),
      });
    }
    const log: string[] = [];
    // Marks this run's own entries in the history, which all tests of the owner share.
    const mine = unique("m").replace(/[^a-z0-9]/gi, "");
    page.on("dialog", (dialog) => void dialog.accept().catch(() => undefined));
    // The last query that was sent, as the server got it.
    let sent: { source: string; sql: string } | null = null;
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/orgs\/[^/]+\/query$/.test(request.url())) {
        const body = request.postDataJSON() as {
          queries: { datasourceId: string; query: { sql: string } }[];
        };
        const first = body.queries[0];
        if (first !== undefined) sent = { source: first.datasourceId, sql: first.query.sql };
      }
    });
    consoleGuard.allow(/ERR_ABORTED|status of 409/);
    // Answers take a different time each, so they may overtake each other.
    await page.route(/\/orgs\/[^/]+\/query$/, async (route) => {
      const wait = Math.floor(delays() * 900);
      await new Promise((done) => setTimeout(done, wait));
      await route.continue().catch(() => undefined);
    });
    await signInOwner(page);
    await page.goto(`/explore?source=${a.id}`);
    await expect(editor(page)).toBeVisible();
    let count = 0;

    const steps: Record<string, (page: Page) => Promise<void>> = {
      type: async () => {
        count += 1;
        await write(page, marker(`typed-${mine}-${count}`));
      },
      run: async () => {
        if (await runButton(page).isEnabled().catch(() => false)) await runButton(page).click();
      },
      typeAndRun: async () => {
        count += 1;
        await write(page, marker(`ran-${mine}-${count}`));
        await page.keyboard.press("ControlOrMeta+Enter");
      },
      source: async () => {
        await selectOption(sourceSelect(page), { label: pick([a.name, b.name]) });
      },
      history: async () => {
        const button = page.getByRole("button", {
          name: t("explore.history.button"),
          exact: true,
        });
        if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
        const entries = page
          .getByRole("list", { name: t("explore.history.title") })
          .getByRole("button", { name: new RegExp(`^${t("explore.history.load")}`) })
          .filter({ hasText: mine });
        await page.waitForTimeout(500);
        const many = await entries.count();
        if (many > 0) await entries.nth(Math.floor(next() * Math.min(many, 5))).click();
      },
      save: async () => {
        await page.keyboard.press("ControlOrMeta+S");
        const dialog = page.getByRole("dialog", { name: t("analyses.save.title") });
        await page.waitForTimeout(700);
        if (await dialog.isVisible()) await page.keyboard.press("Escape");
        if (await dialog.isVisible()) await page.keyboard.press("Escape");
      },
      open: async () => {
        const target = pick(saved);
        if (await heading(page, target.title).isVisible()) return;
        await page.getByRole("button", { name: t("analyses.explore.open"), exact: true }).click();
        const dialog = page.getByRole("dialog", { name: t("analyses.open.title") });
        await dialog.getByRole("combobox").fill(target.title);
        await dialog.getByRole("option", { name: new RegExp(target.title) }).click();
        const discard = page.getByRole("button", { name: t("analyses.leave.discard") });
        await expect(discard.or(heading(page, target.title)).first()).toBeVisible();
        if (await discard.isVisible()) await discard.click();
        await expect(heading(page, target.title)).toBeVisible();
      },
      range: async () => {
        await page
          .getByRole("button", { name: /^Time range/ })
          .first()
          .click();
        await page
          .getByRole("button", {
            name: t(pick(["dashboards.time.last1h", "dashboards.time.last6h"])),
            exact: true,
          })
          .click();
      },
      undo: async () => {
        await editor(page).click();
        await page.keyboard.press("ControlOrMeta+Z");
        await page.keyboard.press("Escape");
      },
      redo: async () => {
        await editor(page).click();
        await page.keyboard.press("ControlOrMeta+Shift+Z");
        await page.keyboard.press("Escape");
      },
      back: async () => {
        await page.goBack({ timeout: 5000 }).catch(() => null);
        await stayInExplore();
      },
      forward: async () => {
        await page.goForward({ timeout: 5000 }).catch(() => null);
        await stayInExplore();
      },
      reload: async () => {
        sent = null;
        await page.reload();
        await expect(editor(page)).toBeVisible();
      },
    };
    async function stayInExplore() {
      await page.waitForTimeout(400);
      const discard = page.getByRole("button", { name: t("analyses.leave.discard") });
      if (await discard.isVisible()) await discard.click();
      if (!new URL(page.url()).pathname.startsWith("/explore")) {
        sent = null;
        await page.goto(`/explore?source=${a.id}`);
      }
      await expect(editor(page)).toBeVisible();
    }

    const trail = () => `seed ${seed}: ${log.join(" > ")}`;
    async function check() {
      await expect(result(page).and(page.locator('[aria-busy="true"]')), trail()).toHaveCount(0);
      await page.waitForTimeout(1100);
      // The result belongs to the query sent last.
      if (sent !== null && (await result(page).count()) > 0) {
        const text = /'([^']+)'/.exec((sent as { sql: string }).sql)?.[1] ?? "";
        await expect(
          result(page).getByText(text, { exact: true }).first(),
          `the result is not the one of the last query. ${trail()}`,
        ).toBeVisible();
      }
      // The address, the heading and the "Changed" mark agree with what is stored.
      const id = new URL(page.url()).searchParams.get("analysis");
      const open = saved.find((one) => one.id === id);
      if (open !== undefined) {
        await expect(heading(page, open.title), `another analysis is shown. ${trail()}`).toBeVisible();
        const stored = (await (
          await owner.context.get(`/api/orgs/${owner.orgId}/analyses/${open.id}`)
        ).json()) as { model: { targets: { datasourceId: string; query: { sql: string } }[] } };
        const target = stored.model.targets[0];
        const same =
          (await editor(page).innerText()).trim() === target?.query.sql.trim() &&
          (await sourceSelect(page).innerText()).includes(
            target.datasourceId === a.id ? a.name : b.name,
          );
        // DATA-5 (its own test): the version from the cache is on screen, and the page says so.
        const at = page.getByRole("button", { name: t("analyses.conflict.compare") });
        if (!same && (await at.count()) > 0) return;
        await expect(
          page.getByText(t("analyses.explore.changed"), { exact: true }),
          `the "Changed" mark is wrong (stored: ${target?.query.sql}). ${trail()}`,
        ).toHaveCount(same ? 0 : 1);
      } else {
        for (const one of saved) {
          await expect(heading(page, one.title), `a closed analysis shows. ${trail()}`).toHaveCount(0);
        }
      }
    }

    // Now and then without waiting in between, so steps meet answers under way.
    await openSaved(page, (saved[0] as { title: string }).title);
    for (let step = 0; step < 40; step += 1) {
      const name = pick([
        ...Object.keys(steps),
        "type",
        "typeAndRun",
        "typeAndRun",
        "source",
        "open",
        "open",
        "save",
      ]);
      log.push(name);
      await test.step(`${step} ${name}`, () => steps[name]?.(page) ?? Promise.resolve());
      if (next() < 0.5) await check();
    }
    await check();
    await owner.dispose();
  });
}
