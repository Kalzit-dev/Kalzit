import type { Page } from "@playwright/test";
import { t } from "./support/i18n";
import { DIALOG_BODIES, findOverflow } from "./support/overflow";
import { MAIN_PAGES, openMainPage } from "./support/pages";
import { expect, signInOwner, test } from "./support/test";

async function expectNothingSticksOut(page: Page): Promise<void> {
  const overflow = await findOverflow(page);
  expect(overflow.offenders).toEqual([]);
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.width);
}

// German words run longer, so both languages are checked.
for (const variant of [
  { locale: "en-US", language: "en" },
  { locale: "de-DE", language: "de" },
] as const) {
  test.describe(`360 px wide, ${variant.language}`, () => {
    test.use({ viewport: { width: 360, height: 740 }, locale: variant.locale });

    for (const main of MAIN_PAGES) {
      test(`${main.name}: nothing sticks out to the right`, async ({ page, world }) => {
        await signInOwner(page, variant.language);
        await openMainPage(page, main, world, variant.language);
        await expectNothingSticksOut(page);
        // The trail in the top bar names the page everywhere, the settings and Explore included,
        // and marks only the page itself as current (not the levels above it).
        const current = page.locator('.breadcrumbs [aria-current="page"]');
        await expect(current).toHaveCount(1);
        expect(((await current.textContent()) ?? "").trim()).not.toBe("");
      });
    }
  });
}

/**
 * The other widths the UI has to hold: a large phone, both sides of the 48rem breakpoint (768 and
 * 1024), a narrow desktop window (900) and a wide desktop. On the pages with the most layout (lists, the dashboard and its
 * editor, settings, forms), in English; the full set runs at 360 px above.
 */
const KEY_PAGES = new Set([
  "home",
  "dashboards",
  "dashboard",
  "panel editor",
  "dashboard settings",
  "explore result",
  "data sources",
  "data source kinds",
  "data source",
  "members",
  "server settings",
  "account",
]);

for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 900, height: 720 },
  { width: 1024, height: 768 },
  { width: 1920, height: 1080 },
]) {
  test.describe(`${viewport.width} px wide`, () => {
    test.use({ viewport, locale: "en-US" });

    for (const main of MAIN_PAGES.filter((m) => KEY_PAGES.has(m.name))) {
      test(`${main.name}: nothing sticks out to the right`, async ({ page, world }) => {
        await signInOwner(page, "en");
        await openMainPage(page, main, world, "en");
        await expectNothingSticksOut(page);
      });
    }
  });
}

/**
 * What the UI pass of 2026-11 found squeezed or split (docs/quality/ui-pass-2026-11.md), measured
 * so it stays put: the member and report rows on a laptop, in German, whose words run longest, and
 * the one toolbar row of the dashboard and of Explore on a desktop.
 */
const mainPage = (name: string) => {
  const found = MAIN_PAGES.find((main) => main.name === name);
  if (found === undefined) {
    throw new Error(`no main page ${name}`);
  }
  return found;
};

/** How many rows the boxes stand in: tops further apart than half a control start a new row. */
const rowsOf = (tops: number[]) =>
  [...tops].sort((a, b) => a - b).filter((top, i, all) => i === 0 || top - (all[i - 1] ?? top) > 16)
    .length;

test.describe("a laptop's width in German", () => {
  test.use({ viewport: { width: 1024, height: 768 }, locale: "de-DE" });

  test("members: the role is readable and the address stays on one line", async ({
    page,
    world,
  }) => {
    await signInOwner(page, "de");
    await openMainPage(page, mainPage("members"), world, "de");
    const table = page.getByRole("table", { name: t("admin.members.cardTitle", {}, "de") });
    const roles = table.getByRole("combobox");
    await expect(roles.first()).toBeVisible();
    // The closed select shows its whole value ("Eigentümer"), not an initial and an ellipsis.
    const cut = await roles.evaluateAll((selects) =>
      selects.map((select) => {
        const label = select.querySelector(".select__label") ?? select;
        return label.scrollWidth - label.clientWidth;
      }),
    );
    expect(Math.max(...cut)).toBeLessThanOrEqual(0);
    // One line per address: cut with an ellipsis if need be and then whole in its title, and
    // without a title that only repeats it while it fits.
    const address = table.locator(".admin-person .admin-table__mono");
    const measured = () =>
      address.evaluateAll((all) =>
        all.map((one) => ({
          lines: Math.round(
            one.getBoundingClientRect().height /
              Number.parseFloat(getComputedStyle(one).lineHeight),
          ),
          titled:
            one.scrollWidth > one.clientWidth + 1
              ? one.getAttribute("title") === one.textContent
              : !one.hasAttribute("title"),
        })),
      );
    const addresses = await measured();
    expect(addresses.length).toBeGreaterThan(0);
    expect(addresses).toEqual(addresses.map(() => ({ lines: 1, titled: true })));
    // A column too narrow for an address cuts it: its whole text is in the title then. The
    // first address is given room first, so that it is the narrowing that brings the title.
    const first = address.first();
    const whole = (await first.textContent()) ?? "";
    expect(whole).not.toBe("");
    await first.evaluate((one) => {
      one.style.display = "block";
      one.style.width = "max-content";
    });
    expect(await first.evaluate((one) => one.scrollWidth > one.clientWidth + 1)).toBe(false);
    await expect(first).not.toHaveAttribute("title");
    await first.evaluate((one) => {
      one.style.display = "block";
      one.style.width = "4ch";
    });
    expect(await first.evaluate((one) => one.scrollWidth > one.clientWidth + 1)).toBe(true);
    await expect(first).toHaveAttribute("title", whole);
    expect(await measured()).toEqual(addresses);
    await first.evaluate((one) => {
      one.style.display = "";
      one.style.width = "";
    });
    await expectNothingSticksOut(page);
  });

  test("reports: a row is as tall as its name and content, not five lines", async ({
    page,
    world,
  }) => {
    await signInOwner(page, "de");
    await openMainPage(page, mainPage("reports"), world, "de");
    const rows = page.getByRole("table").locator("tbody tr");
    const heights = await rows.evaluateAll((all) =>
      all.map((row) => row.getBoundingClientRect().height),
    );
    expect(heights.length).toBeGreaterThan(0);
    // The seeded report's long name on two lines, its content and its format and creator on one
    // each, and the cell's padding.
    expect(Math.max(...heights)).toBeLessThanOrEqual(104);
    // Schedule, format, recipients and the dates stay on one line each.
    const wrapped = await rows
      .first()
      .locator("td[data-label]")
      .evaluateAll(
        (cells) =>
          cells.filter((cell) => {
            // The cell is as tall as the row; what counts is the height of its own content.
            const content = document.createRange();
            content.selectNodeContents(cell);
            return (
              content.getBoundingClientRect().height >
              1.5 * Number.parseFloat(getComputedStyle(cell).lineHeight)
            );
          }).length,
      );
    expect(wrapped).toBe(0);
    await expectNothingSticksOut(page);
  });

  test("reports: many weekdays and a suspended report leave the name its room", async ({
    page,
    world,
  }) => {
    // The reports as the server answers them, and one more with the longest cells: six weekdays, a
    // suspension with its reason and a last run with its state and time.
    const name = "Wochenbericht Vertrieb Nord und Süd";
    await page.route(/\/api\/orgs\/[^/]+\/reports\?limit=200$/, async (route) => {
      const answer = await route.fetch();
      const body = (await answer.json()) as { items: Record<string, unknown>[] };
      const [seeded] = body.items;
      if (seeded !== undefined) {
        const at = Date.UTC(2026, 10, 16, 6);
        const reason = { code: "reports.creator_no_source", message: "" };
        body.items.push({
          ...seeded,
          id: "suspended",
          name,
          schedule: {
            kind: "weekly",
            time: "07:00",
            weekdays: ["mon", "tue", "wed", "thu", "fri", "sat"],
          },
          suspended: { ...reason, since: at },
          nextRunAt: null,
          lastRun: {
            id: "suspended-run",
            trigger: "schedule",
            attempt: 1,
            triggeredBy: null,
            scheduledFor: at,
            status: "suspended",
            createdAt: at,
            startedAt: at,
            finishedAt: at,
            error: reason,
            recipients: 1,
            sent: 0,
            skippedRecipients: 0,
            csvWithheld: 0,
            attachmentBytes: 0,
            pages: 0,
            outcome: null,
          },
        });
      }
      await route.fulfill({ response: answer, json: body });
    });
    await signInOwner(page, "de");
    await openMainPage(page, mainPage("reports"), world, "de");
    const table = page.getByRole("table");
    const row = table.getByRole("row").filter({
      has: page.getByRole("link", { name, exact: true }),
    });
    await expect(row.getByText(t("reports.state.suspended", {}, "de")).first()).toBeVisible();
    // Just below and just above the list's width from which its cells keep one line (44rem), and on
    // to a wider laptop window.
    for (const width of [1000, 1010, 1024, 1060, 1100]) {
      await page.setViewportSize({ width, height: 768 });
      // Words that go on in the next line, a break after a hyphen aside.
      const broken = await table.evaluate((element) => {
        const found: string[] = [];
        const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (texts.nextNode()) {
          const node = texts.currentNode;
          if (node.parentElement?.closest(".visually-hidden") !== null) continue;
          for (const word of (node.textContent ?? "").matchAll(/[^\s-]+-?/g)) {
            const range = document.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            const lines = new Set([...range.getClientRects()].map((box) => Math.round(box.top)));
            if (lines.size > 1) found.push(word[0]);
          }
        }
        return found;
      });
      expect(broken, `words broken at ${width} px`).toEqual([]);
      // The name keeps its room beside the longest cells: 10rem at least.
      const nameCell = await row.locator("td").first().boundingBox();
      expect(nameCell?.width ?? 0, `the name's column at ${width} px`).toBeGreaterThanOrEqual(160);
      // The table fits its box: nothing of a report has to be scrolled to.
      const beyond = await table.evaluate((element) => {
        const box = element.parentElement;
        return box === null ? 0 : box.scrollWidth - box.clientWidth;
      });
      expect(beyond, `the table wider than its box at ${width} px`).toBeLessThanOrEqual(0);
      await expectNothingSticksOut(page);
    }
  });
});

for (const variant of [
  { locale: "en-US", language: "en" },
  { locale: "de-DE", language: "de" },
] as const) {
  test.describe(`a desktop's width, ${variant.language}`, () => {
    test.use({ viewport: { width: 1440, height: 900 }, locale: variant.locale });

    test("dashboard: the filters and the tools share one row", async ({ page, world }) => {
      await signInOwner(page, variant.language);
      await openMainPage(page, mainPage("dashboard"), world, variant.language);
      const tops = await page
        .locator(".dash-toolbar .variables__item, .dash-toolbar__tools button")
        .evaluateAll((all) =>
          all
            .map((control) => control.getBoundingClientRect())
            .filter((box) => box.width > 0)
            .map((box) => box.top + box.height / 2),
        );
      expect(tops.length).toBeGreaterThan(3);
      expect(rowsOf(tops)).toBe(1);
    });

    test("Explore: the data source and the tools share one row", async ({ page, world }) => {
      await signInOwner(page, variant.language);
      await openMainPage(page, mainPage("explore"), world, variant.language);
      const toolbar = page.getByRole("group", {
        name: t("explore.bar.label", {}, variant.language),
        exact: true,
      });
      await expect(
        toolbar.getByRole("button", { name: t("explore.run", {}, variant.language) }),
      ).toBeVisible();
      const tops = await toolbar.locator("button").evaluateAll((all) =>
        all
          .map((control) => control.getBoundingClientRect())
          .filter((box) => box.width > 0)
          .map((box) => box.top + box.height / 2),
      );
      expect(tops.length).toBeGreaterThan(4);
      expect(rowsOf(tops)).toBe(1);
      // History keeps its name whether it shows its word or only its icon.
      await expect(
        toolbar.getByRole("button", {
          name: t("explore.history.button", {}, variant.language),
          exact: true,
        }),
      ).toBeVisible();
    });
  });
}

test.describe("a phone's width", () => {
  test.use({ viewport: { width: 390, height: 844 }, locale: "de-DE" });

  test("a deep trail is the bar's title: the page, its parent small above it", async ({
    page,
    world,
  }) => {
    await signInOwner(page, "de");
    await openMainPage(page, mainPage("plugin page"), world, "de");
    const trail = page.getByRole("navigation", { name: t("shell.breadcrumbs", {}, "de") });
    await expect(trail.locator('[aria-current="page"]')).toHaveCount(1);
    const items = await trail.locator(".breadcrumbs__item").evaluateAll((all) =>
      all.map((item) => {
        const box = item.getBoundingClientRect();
        return {
          shown: box.width > 0,
          top: Math.round(box.top),
          bottom: Math.round(box.bottom),
          size: Number.parseFloat(getComputedStyle(item).fontSize),
        };
      }),
    );
    // Verwaltung / Server / Plugins / the plugin: the upper levels go; the parent stands small
    // above the page's name (board MobileNav, decision 8), each on one line of its own.
    expect(items.length).toBeGreaterThan(2);
    const shown = items.filter((item) => item.shown);
    expect(shown).toHaveLength(2);
    const [parent, current] = shown;
    expect(parent?.bottom).toBeLessThanOrEqual(current?.top ?? 0);
    expect(parent?.size).toBeLessThan(current?.size ?? 0);
    await expect(trail.getByRole("link", { name: t("admin.title", {}, "de") })).toBeHidden();
    // The parent is a link back (the only link shown); the bar stays 48 px high with both lines.
    await expect(trail.getByRole("link")).toHaveCount(1);
    await expect(trail.getByRole("link")).toBeVisible();
    const bar = await page.locator(".top-bar").boundingBox();
    expect(Math.round(bar?.height ?? 0)).toBeLessThanOrEqual(49);
  });
});

/**
 * Probes that the check above can fail: content too wide for a dialog whose body scrolls
 * (overflow: auto) must be caught, not hidden behind the body's scrollbar.
 */
test.describe("the overflow check itself", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  const PROBES = {
    "a 900 px block": (body: Element) => {
      const block = document.createElement("div");
      block.style.width = "900px";
      block.style.height = "4px";
      body.append(block);
    },
    // Preformatted, so it cannot wrap: a plain long word wraps in these dialogs by design
    // (overflow-wrap: break-word) and overflows nothing.
    "an unbreakable 80-character line": (body: Element) => {
      const line = document.createElement("pre");
      line.textContent = "x".repeat(80);
      body.append(line);
    },
  } as const;

  for (const [name, inject] of Object.entries(PROBES)) {
    for (const main of MAIN_PAGES.filter((m) => m.name === "add member")) {
      // Asserted, not marked as expected to fail: a probe that fails for any other reason (the
      // dialog not opening) must not pass, and the report shows it as passed, not as a red cross.
      test(`${name} in the ${main.name} dialog is caught`, async ({ page, world }) => {
        await signInOwner(page);
        await openMainPage(page, main, world, "en");
        // The page as it is fits, so what is caught below is the probe.
        await expectNothingSticksOut(page);
        await page.locator(DIALOG_BODIES).first().evaluate(inject);
        const overflow = await findOverflow(page);
        expect(
          overflow.offenders.length > 0 || overflow.scrollWidth > overflow.width,
          `the probe was not caught: ${JSON.stringify(overflow)}`,
        ).toBe(true);
      });
    }
  }
});
