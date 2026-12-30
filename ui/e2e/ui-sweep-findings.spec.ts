import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { de, t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * What the UI sweep before 0.8.9 found (docs/quality/ui/glitch-triage-089.md): the day field's
 * calendar on narrow windows (SW-1), the policy pages without the alerting status (SW-2), the end
 * of the self-registration on a phone (SW-7) and the handbook's articles on a phone (SW-17).
 */

/** The page's width beyond the window, and every day of the calendar that is not whole in it. */
async function misplaced(page: Page, calendar: Locator): Promise<{ page: number; days: string[] }> {
  const days = await calendar.locator("button.calendar__day").evaluateAll((all) =>
    all.flatMap((day) => {
      const at = day.getBoundingClientRect();
      const inside =
        at.width > 0 &&
        at.left >= 0 &&
        at.top >= 0 &&
        at.right <= window.innerWidth &&
        at.bottom <= window.innerHeight;
      // Reachable too: what stands at its middle is the day itself.
      const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
      return inside && hit !== null && day.contains(hit)
        ? []
        : [`${day.getAttribute("aria-label")} at ${Math.round(at.left)},${Math.round(at.top)}`];
    }),
  );
  const beyond = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  return { page: beyond, days };
}

const WHOLE = { page: 0, days: [] };

/**
 * The audit log's days of one's own: in the filters' sheet on a phone, in the time range's popover
 * from a tablet's width on.
 */
async function openDays(page: Page): Promise<Locator> {
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  await page
    .getByRole("group", { name: t("admin.audit.filters") })
    .getByRole("button", {
      name: new RegExp(`^${t(phone ? "common.filter.title" : "admin.audit.period")}`),
    })
    .click();
  const box = page.getByRole("dialog", {
    name: t(phone ? "common.filter.title" : "admin.audit.period"),
  });
  await box.getByRole("radio", { name: t("admin.audit.ownPeriod") }).check();
  return box;
}

for (const path of ["/admin/org/audit", "/admin/server/audit"]) {
  test(`every day of the calendar can be reached at every width on ${path}`, {
    tag: path === "/admin/org/audit" ? "@smoke" : [],
  }, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await signInOwner(page);
    await page.goto(path);
    for (const width of [320, 360, 768, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      const filters = await openDays(page);
      for (const [field, label] of [
        ["admin.audit.from", "serverAdmin.audit.pickFrom"],
        ["admin.audit.to", "serverAdmin.audit.pickTo"],
      ] as const) {
        const button = filters.getByRole("button", { name: t(label), exact: true });
        // At the upper and lower edge of the box, as far as it scrolls.
        for (const block of ["start", "end"] as const) {
          await button.evaluate((element, at) => element.scrollIntoView({ block: at }), block);
          await button.click();
          const calendar = filters.getByRole("table", { name: new RegExp(`^${t(label)}`) });
          await expect(calendar).toBeVisible();
          await expect
            .poll(() => misplaced(page, calendar), { message: `${width} px, ${label}, ${block}` })
            .toEqual(WHOLE);
          if (block === "start") {
            await page.keyboard.press("Escape");
          } else {
            await calendar.locator("button.calendar__day").last().click();
            await expect(filters.getByLabel(t(field), { exact: true })).toHaveValue(
              /^\d{4}-\d{2}-\d{2}$/,
            );
            await filters.getByLabel(t(field), { exact: true }).fill("");
          }
          await expect(calendar).toBeHidden();
        }
      }
      await page.keyboard.press("Escape");
      await expect(filters).toBeHidden();
    }
  });
}

test("the calendar keeps its size and its place from month to month", {
  tag: "@smoke",
}, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await signInOwner(page);
  await page.goto("/admin/org/audit");
  const filters = await openDays(page);
  await filters.getByLabel(t("admin.audit.from"), { exact: true }).fill("2026-07-15");
  const label = t("serverAdmin.audit.pickFrom");
  await filters.getByRole("button", { name: label, exact: true }).click();
  const popover = filters.locator(".admin-date-field__calendar");
  const next = popover.getByRole("button", { name: t("toolbar.calendar.nextMonth") });
  const place = async () => ({ box: await popover.boundingBox(), next: await next.boundingBox() });
  const first = await place();
  // From July 2026: five weeks, six in August, four in February 2027 (weeks from Monday on).
  const weeks = new Set<number>();
  for (let month = 0; month < 12; month += 1) {
    weeks.add(await popover.getByRole("row").count());
    expect(await misplaced(page, popover), `month ${month}`).toEqual(WHOLE);
    expect(await place(), `month ${month}`).toEqual(first);
    await next.click();
  }
  expect([...weeks].sort()).toEqual([5, 6, 7]);
});

test("every day a token may expire on can be reached in its dialog", async ({ page }) => {
  const owner = await Api.owner();
  // Lowercase letters, digits and hyphens only.
  const name = unique("export")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  const made = await owner.context.post(`/api/orgs/${owner.orgId}/service-accounts`, {
    data: { name, role: "viewer" },
  });
  expect(made.status()).toBe(201);
  await owner.dispose();
  // Wide first, where the choices of the expiry are radio buttons (a select on a phone).
  await page.setViewportSize({ width: 1024, height: 800 });
  await signInOwner(page);
  await page.goto("/admin/org/service-accounts");
  await page.getByRole("button", { name, exact: true }).click();
  const create = t("admin.serviceAccounts.createToken");
  const detail = page.getByRole("region", { name, exact: true });
  await detail.getByRole("button", { name: create }).click();
  const dialog = page.getByRole("dialog", { name: t("admin.serviceAccounts.tokenFor", { name }) });
  await dialog.getByRole("radio", { name: t("admin.serviceAccounts.pickDate") }).click();
  const pick = dialog.getByRole("button", { name: t("serverAdmin.serviceAccounts.pickExpiry") });
  await pick.click();
  for (const width of [1024, 768, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const days = dialog.locator("button.calendar__day");
    // The dialog scrolls: its last day, then nothing wider than the dialog.
    await days.last().scrollIntoViewIfNeeded();
    await expect(days.last()).toBeInViewport({ ratio: 1 });
    const beyond = await days.evaluateAll((all) => {
      const box = all[0]?.closest("[role=dialog], dialog")?.getBoundingClientRect();
      return all.filter((day) => {
        const at = day.getBoundingClientRect();
        return box === undefined || at.left < box.left || at.right > box.right;
      }).length;
    });
    expect(beyond, `${width} px`).toBe(0);
  }
});

const STATUS = /\/api\/orgs\/[^/]+\/alerting\/status$/;

for (const { status, code } of [
  { status: 403, code: "forbidden" },
  { status: 500, code: "internal" },
]) {
  test(`the policy pages say a ${status} of the alerting status and load on another try`, {
    tag: status === 403 ? "@smoke" : [],
  }, async ({ page, consoleGuard }) => {
    // The refusals themselves, which the browser logs as failed resources.
    consoleGuard.allow(new RegExp(`status of ${status} .*/alerting/status`));
    const owner = await Api.owner();
    const answer = await owner.context.get(`/api/orgs/${owner.orgId}/alerting/policies`);
    const { items } = (await answer.json()) as { items: { id: string; isRoot: boolean }[] };
    const root = items.find((item) => item.isRoot)?.id ?? "";
    expect(root).not.toBe("");
    await owner.dispose();
    await signInOwner(page);
    const failed = page.getByRole("heading", { name: t("alerting.policyTree.loadFailed") });
    for (const path of [
      "/alerting/policies",
      "/alerting/policies/new",
      `/alerting/policies/${root}`,
    ]) {
      let asked = 0;
      let refusing = true;
      let release = () => {};
      const clicked = new Promise<void>((done) => {
        release = done;
      });
      await page.route(STATUS, async (route) => {
        asked += 1;
        if (refusing) {
          return route.fulfill({ status, json: { error: { code, message: code } } });
        }
        await clicked;
        return route.fallback();
      });
      await page.goto(path);
      await expect(failed, path).toBeVisible({ timeout: 15_000 });
      // It stays, and the page does not ask over and over.
      const before = asked;
      await page.waitForTimeout(1_000);
      await expect(failed, path).toBeVisible();
      expect(asked - before, path).toBeLessThanOrEqual(3);
      // The page also asks by itself: twice more after a 500, then every 30 s. The reason stands
      // there once those tries are used up. From here on the server answers, but nothing before
      // the click: otherwise a try of the page's own could load it and take the button away.
      await expect(page.getByText(t(`errors.${code}`)), path).toBeVisible();
      refusing = false;
      try {
        await page.getByRole("button", { name: t("common.retry") }).click();
      } finally {
        release();
      }
      await expect(failed, path).toBeHidden();
      await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
    }
  });
}

for (const language of ["en", "de"] as const) {
  test.describe(`the handbook on a phone in ${language}`, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-US" });

    test("no article is wider than the screen", async ({ page }) => {
      test.slow();
      await page.setViewportSize({ width: 360, height: 800 });
      await signInOwner(page, language);
      await page.goto("/handbook/overview");
      await expect(page.locator(".hb-article h1")).toBeVisible();
      const articles = await page
        .locator("a.hb-nav__link")
        .evaluateAll((all) => all.map((link) => link.getAttribute("href") ?? ""));
      expect(articles.length).toBeGreaterThan(30);
      const wrong: string[] = [];
      for (const article of articles) {
        await page.goto(article);
        await expect(page.locator(".hb-article h1"), article).toBeVisible();
        for (const width of [360, 320]) {
          await page.setViewportSize({ width, height: 800 });
          const out = await page.locator(".hb-article").evaluate((root) => {
            const edge = root.getBoundingClientRect().right + 1;
            // What stands in a box that scrolls sideways may be wider than it.
            const inScroller = (element: Element): boolean => {
              const box = element.parentElement;
              if (box === null || box === root) return false;
              return /auto|scroll/.test(getComputedStyle(box).overflowX) || inScroller(box);
            };
            const first = [...root.querySelectorAll("*")].find(
              (element) => element.getBoundingClientRect().right > edge && !inScroller(element),
            );
            const beyond = document.documentElement.scrollWidth - window.innerWidth;
            // A table stacks: its last columns are not only there after scrolling (SW-20).
            const wide = [...root.querySelectorAll(".hb-table")].filter(
              (frame) => frame.scrollWidth > frame.clientWidth + 1,
            );
            return first === undefined && beyond <= 0 && wide.length === 0
              ? null
              : `${first?.tagName} "${first?.textContent?.slice(0, 40)}", page +${beyond}, ` +
                  `tables that scroll: ${wide.map((one) => one.getAttribute("aria-label")).join("; ")}`;
          });
          if (out !== null) wrong.push(`${article} at ${width} px: ${out}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  });
}

test.describe("self-registration on a phone", () => {
  test.use({ locale: "de-DE" });

  test("a long address and both buttons stay whole", async ({ page }) => {
    await page.route(/\/api\/auth\/registration$/, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({
            json: {
              available: true,
              requiresApproval: true,
              allowedDomains: ["nordlicht-logistik.example"],
            },
          })
        : route.fulfill({ status: 202, json: { accepted: true } }),
    );
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/register");
    const address = "aleksandra.wojciechowska@nordlicht-logistik.example";
    await page.getByLabel(de("access.login.email")).fill(address);
    await page.getByRole("button", { name: de("access.signup.send") }).click();
    await expect(
      page.getByRole("heading", { name: de("serverAdmin.visitor.sentTitle") }),
    ).toBeVisible();
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      const text = await page.getByText(address, { exact: true }).evaluate((element) => {
        const at = element.getBoundingClientRect();
        const line = (element.parentElement as HTMLElement).getBoundingClientRect();
        return { left: at.left - line.left, right: line.right - at.right };
      });
      expect(text.left, `address at ${width} px`).toBeGreaterThanOrEqual(-0.5);
      expect(text.right, `address at ${width} px`).toBeGreaterThanOrEqual(-0.5);
      const cut = await page.locator(".access-end__actions > button").evaluateAll((all) =>
        all.flatMap((button) => {
          const label = document.createRange();
          label.selectNodeContents(button);
          const inner = label.getBoundingClientRect();
          const box = button.getBoundingClientRect();
          return inner.left < box.left || inner.right > box.right || box.right > window.innerWidth
            ? [button.textContent]
            : [];
        }),
      );
      expect(cut, `labels at ${width} px`).toEqual([]);
    }
  });
});
