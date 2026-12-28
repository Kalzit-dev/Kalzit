import { checkoutTrace, searchFrame, TRACE_ID } from "../src/panels/trace/test/fixture";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { selectOptionsOf } from "./support/select";
import { expect, signInOwner, test } from "./support/test";
import { loadSourceRow } from "./support/ui";

/**
 * Kit pieces of the 0.8.6 UI pass (docs/quality/ui/ui-pass-086.md, batch K) on a phone, where
 * they used to fail: a row menu low in the window (UIP-3) and a tab row longer than the window
 * (UIP-38), which is one select since the phone audit (phone audit D1).
 */
test.describe("kit pieces on a phone", () => {
  test.use({ viewport: { width: 360, height: 900 }, locale: "de-DE" });

  test("a row menu low in the window opens whole, a gutter from the edges", async ({
    page,
    world,
  }) => {
    await signInOwner(page, "de");
    await page.goto("/data-sources");
    const button = page.getByRole("button", {
      name: t("datasources.menu.label", { name: world.sourceName }, "de"),
    });
    await loadSourceRow(page, button, "de");
    // The row's "..." about 60 px above the window's lower edge, as in the finding.
    await button.scrollIntoViewIfNeeded();
    await button.evaluate((element) => element.scrollIntoView({ block: "end" }));
    await page.mouse.move(180, 450);
    await page.mouse.wheel(0, 60);
    await button.click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const items = menu.getByRole("menuitem");
    expect(await items.count()).toBeGreaterThanOrEqual(5);
    const box = await menu.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        scrolls: element.scrollHeight > element.clientHeight + 1,
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
      };
    });
    // Every item shows without scrolling inside the menu, and the menu keeps 16 px to the edges.
    expect(box.scrolls).toBe(false);
    expect(box.left).toBeGreaterThanOrEqual(16);
    expect(box.top).toBeGreaterThanOrEqual(16);
    expect(box.right).toBeLessThanOrEqual(box.width - 16);
    expect(box.bottom).toBeLessThanOrEqual(box.height - 16);
    for (const item of await items.all()) {
      await expect(item).toBeInViewport({ ratio: 1 });
    }
    // It does not cover its own button.
    const trigger = await button.boundingBox();
    expect(trigger).not.toBeNull();
    if (trigger !== null) {
      const overlaps = box.top < trigger.y + trigger.height && box.bottom > trigger.y;
      expect(overlaps).toBe(false);
    }
  });

  test("a tab row longer than the window is one select with every tab", async ({ page }) => {
    await signInOwner(page, "de");
    const me = (await (await page.request.get("/api/me")).json()) as { orgs: { id: string }[] };
    const orgId = me.orgs[0]?.id ?? "";
    await page.goto(`/admin/server/organizations/${orgId}?tab=audit`);
    const name = t("admin.orgPage.tabs", {}, "de");
    const overview = t("admin.orgPage.tab.overview", {}, "de");
    const audit = t("admin.orgPage.tab.audit", {}, "de");
    const select = page.getByRole("combobox", { name, exact: true });
    await expect(select).toBeVisible();
    // The row itself is gone, for the eye and for a screen reader.
    const row = page.getByRole("tablist", { name });
    await expect(row).toHaveCount(0);
    // The select lies whole in the window, and the page does not get wider.
    await expect(select).toBeInViewport({ ratio: 1 });
    const page360 = await page.evaluate(() => ({
      pageWidth: document.documentElement.scrollWidth,
      windowWidth: document.documentElement.clientWidth,
    }));
    expect(page360.pageWidth).toBeLessThanOrEqual(page360.windowWidth);
    // It shows the chosen tab, the last one, uncut.
    const shown = select.locator(".select__label");
    await expect(shown).toHaveText(audit);
    const cut = await shown.evaluate((label) => label.scrollWidth - label.clientWidth);
    expect(cut).toBeLessThanOrEqual(0);
    // Its list holds every tab of the row, in the row's order, a count in brackets.
    const hidden = page.locator(`.tabs[data-collapsed][aria-label="${name}"] .tabs__tab`);
    const tabs = await hidden.evaluateAll((all) =>
      all.map((tab) => {
        const count = tab.querySelector(".tabs__count")?.textContent ?? null;
        const whole = tab.textContent ?? "";
        return count === null
          ? whole.trim()
          : `${whole.slice(0, whole.length - count.length).trim()} (${count})`;
      }),
    );
    expect(tabs[0]).toBe(overview);
    expect(tabs.at(-1)).toBe(audit);
    const options = await selectOptionsOf(select);
    await expect(options).toHaveText(tabs);
    for (const option of await options.all()) {
      await expect(option).toBeInViewport({ ratio: 1 });
    }
    await expect(options.last()).toHaveAttribute("aria-selected", "true");
    // The keys reach the first tab, and the address follows.
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await expect(shown).toHaveText(overview);
    await expect(page).not.toHaveURL(/tab=audit/);
    await expect(select).toBeFocused();
    // Where the tabs fit, the row is back, on one line and with the same tab.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(select).toHaveCount(0);
    await expect(row.getByRole("tab", { selected: true })).toHaveText(overview);
    const rowTabs = row.getByRole("tab");
    const tops = await rowTabs.evaluateAll((all) =>
      all.map((tab) => Math.round(tab.getBoundingClientRect().top)),
    );
    expect(tops).toHaveLength(tabs.length);
    expect(new Set(tops).size).toBe(1);
  });

  test("tabs in a short column keep their height and stay clickable (span detail)", async ({
    page,
  }) => {
    const owner = await Api.owner();
    const sourceId = await owner.createSource(unique("Tempo"), "tempo", {
      url: "http://127.0.0.1:3200",
    });
    await owner.dispose();
    // The source's answers, as in traces-settings-apps.spec.ts: a search, then the trace.
    await page.route(/\/api\/orgs\/[^/]+\/query$/, async (route) => {
      const body = route.request().postDataJSON() as {
        queries: { refId: string; datasourceId: string; query: Record<string, unknown> }[];
      };
      const item = body.queries[0];
      if (item === undefined || item.datasourceId !== sourceId) {
        return route.continue();
      }
      const result =
        typeof item.query.traceId === "string"
          ? { shape: "trace", trace: checkoutTrace() }
          : { shape: "frame", frame: searchFrame() };
      return route.fulfill({ json: { results: { [item.refId]: { result } } } });
    });
    // No Tempo stands behind the source: its tags for the search fields come from here too, or
    // the server's 502 for the unreachable address shows in the console (at once on Linux, where
    // a closed port refuses at once; on Windows only after the test, when loopback refuses late).
    await page.route(new RegExp(`/api/orgs/[^/]+/datasources/${sourceId}/schema$`), (route) =>
      route.fulfill({
        json: {
          kind: "labels",
          labels: ["resource.service.name", "name"],
          values: { "resource.service.name": ["frontend", "checkout"], name: ["GET /checkout"] },
        },
      }),
    );
    await signInOwner(page, "de");
    await page.goto(`/explore?source=${sourceId}`);
    // Typed, as a person does: the start help gives way to the first key, which `fill` never sends.
    await page
      .getByRole("combobox", { name: t("traces.query.service", {}, "de") })
      .pressSequentially("frontend");
    await page.getByRole("button", { name: t("explore.run", {}, "de") }).click();
    const list = page.getByRole("table", { name: t("explore.result", {}, "de") });
    await list
      .getByRole("button", { name: t("traces.open", { id: TRACE_ID.slice(0, 8) }, "de") })
      .click();
    const grid = page.getByRole("treegrid", { name: t("explore.result", {}, "de") });
    await grid.locator('[data-span="00f067aa0ba902b7"]').click();
    const detail = page.getByRole("complementary", { name: t("traces.span", {}, "de") });
    await expect(detail.getByText("upstream timeout after 3 retries")).toBeVisible();
    // The four tabs do not fit beside each other here: they are one select.
    const select = detail.getByRole("combobox", { name: t("traces.span", {}, "de"), exact: true });
    await expect(select).toBeVisible();
    await expect(detail.getByRole("tablist")).toHaveCount(0);
    // It is as tall as every control, and its place holds it: the column does not squeeze it.
    const heights = await select.evaluate((button) => {
      const probe = document.createElement("div");
      probe.style.height = "var(--control-height)";
      document.body.append(probe);
      const control = probe.getBoundingClientRect().height;
      probe.remove();
      return {
        control,
        select: button.getBoundingClientRect().height,
        content: button.scrollHeight,
        place: button.closest(".tabs-select")?.getBoundingClientRect().height ?? 0,
      };
    });
    expect(heights.control).toBeGreaterThan(0);
    expect(heights.select).toBeGreaterThanOrEqual(heights.control);
    expect(heights.select).toBeGreaterThanOrEqual(heights.content);
    expect(heights.place).toBeGreaterThanOrEqual(heights.select);
    // Every tab with its count: the span has five attributes, two events and one link.
    const choices = [
      `${t("traces.tab.attributes", {}, "de")} (5)`,
      `${t("traces.tab.events", {}, "de")} (2)`,
      `${t("traces.tab.links", {}, "de")} (1)`,
      t("traces.tab.resource", {}, "de"),
    ];
    const shown = select.locator(".select__label");
    await expect(shown).toHaveText(choices[0] ?? "");
    const options = await selectOptionsOf(select);
    await expect(options).toHaveText(choices);
    await options.nth(1).click();
    await expect(shown).toHaveText(choices[1] ?? "");
    await expect(detail.getByText("connect timeout")).toBeVisible();
  });
});
