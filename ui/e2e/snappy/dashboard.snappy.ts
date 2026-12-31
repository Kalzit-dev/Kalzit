import { type Page, test } from "@playwright/test";
import { t } from "../support/i18n";
import { startEditing, toolbarButton } from "../support/ui";
import { keep, measure, PHONE } from "./probe";
import { readSeed } from "./seed";
import { attempt, elements, open, rest, took } from "./stage";

const PART = "dashboard";
const ROUNDS = 12;
const DIALOG = '[role="dialog"]:not(.shell__sidebar)';

test("time range, refresh and menus", async ({ browser }) => {
  const seed = readSeed();
  const page = await open(browser, `/dashboards/${seed.wideId}`);
  await rest(page);
  const full = Math.floor((await elements(page)) * 0.85);
  const time = page.locator(".time-picker__button").first();
  for (let round = 0; round < ROUNDS; round++) {
    const variant = round === 0 ? "first" : "again";
    await attempt(PART, "Time range", async () => {
      took(
        PART,
        await measure(page, "Open the time picker", { css: DIALOG }, () => time.click(), {
          variant,
        }),
      );
      const preset = page
        .locator(DIALOG)
        .getByRole("button", {
          name: t(round % 2 === 0 ? "dashboards.time.last1h" : "dashboards.time.last24h"),
          exact: true,
        })
        .first();
      took(
        PART,
        await measure(
          page,
          "Choose a time range (20 panels)",
          { gone: DIALOG, elements: full },
          () => preset.click(),
          { variant },
        ),
      );
    });
    await attempt(PART, "Refresh", async () => {
      const refresh = page
        .getByRole("button", { name: t("dashboards.refresh"), exact: true })
        .filter({ visible: true })
        .first();
      took(
        PART,
        await measure(page, "Refresh (20 panels)", { elements: full }, () => refresh.click(), {
          variant,
        }),
      );
    });
    await attempt(PART, "More menu", async () => {
      const more = page.getByRole("button", { name: t("toolbar.more"), exact: true }).first();
      took(
        PART,
        await measure(
          page,
          "Open the dashboard's menu",
          { css: '[role="menu"]' },
          () => more.click(),
          { variant },
        ),
      );
      took(
        PART,
        await measure(
          page,
          "Close the dashboard's menu",
          { gone: '[role="menu"]' },
          () => page.keyboard.press("Escape"),
          { variant, event: "keydown" },
        ),
      );
    });
    await attempt(PART, "Panel menu", async () => {
      const card = page.locator('[data-panel-id="p5"]');
      await card.hover();
      const more = card.getByRole("button", {
        name: t("dashboards.panel.menuNamed", { title: "Panel 5" }),
      });
      took(
        PART,
        await measure(page, "Open a panel's menu", { css: '[role="menu"]' }, () => more.click(), {
          variant,
        }),
      );
      took(
        PART,
        await measure(
          page,
          "Close a panel's menu",
          { gone: '[role="menu"]' },
          () => page.keyboard.press("Escape"),
          { variant, event: "keydown" },
        ),
      );
    });
  }
  await page.context().close();
});

test("the share dialog", async ({ browser }) => {
  const seed = readSeed();
  for (let fresh = 0; fresh < 5; fresh++) {
    await attempt(PART, "Share dialog", async () => {
      const page = await open(browser, `/dashboards/${seed.wideId}`);
      for (let round = 0; round < 3; round++) {
        const variant = round === 0 ? "first" : "again";
        took(
          PART,
          await measure(
            page,
            "Open the share dialog",
            { css: DIALOG },
            () => toolbarButton(page, "toolbar.shareButton"),
            { variant, event: "click" },
          ),
        );
        await page.keyboard.press("Escape");
        await rest(page);
      }
      await page.context().close();
    });
  }
});

/** Moves the pointer in `steps` with a button held and answers the frames meanwhile. */
async function drag(
  page: Page,
  name: string,
  from: { x: number; y: number },
  by: { x: number; y: number },
  variant: string,
) {
  const steps = 60;
  await page.mouse.move(from.x, from.y);
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const own = window as unknown as { __gaps: number[]; __drag: boolean };
    own.__gaps = [];
    own.__drag = true;
    let last = performance.now();
    const next = () => {
      const now = performance.now();
      own.__gaps.push(now - last);
      last = now;
      if (own.__drag) requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  });
  const sample = await measure(
    page,
    `${name}: drop`,
    {},
    async () => {
      await page.mouse.down();
      for (let step = 1; step <= steps; step++) {
        await page.mouse.move(from.x + (by.x * step) / steps, from.y + (by.y * step) / steps);
        await page.waitForTimeout(8);
      }
      await page.evaluate(() => {
        (window as unknown as { __drag: boolean }).__drag = false;
      });
      await page.mouse.up();
    },
    { variant, quiet: 700 },
  );
  const gaps = await page.evaluate(() =>
    (window as unknown as { __gaps: number[] }).__gaps.slice(2),
  );
  const sorted = [...gaps].sort((a, b) => a - b);
  const at = (share: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
  keep(PART, {
    name,
    variant,
    frames: gaps.length,
    p50: at(0.5),
    p95: at(0.95),
    max: at(1),
    slow: gaps.filter((gap) => gap > 34).length,
    longest: sample.longest,
    blocked: sample.blocked,
  });
  process.stdout.write(
    `snappy: ${name}: frame p50 ${at(0.5).toFixed(1)} p95 ${at(0.95).toFixed(1)} max ${at(1).toFixed(1)} longest task ${sample.longest}\n`,
  );
}

test("edit mode, dragging and resizing", async ({ browser }) => {
  test.skip(PHONE, "a phone shows one column; panels are not dragged there");
  const seed = readSeed();
  for (let fresh = 0; fresh < 5; fresh++) {
    await attempt(PART, "Edit mode", async () => {
      const page = await open(browser, `/dashboards/${seed.wideId}`);
      await rest(page);
      took(
        PART,
        await measure(page, "Edit mode on (20 panels)", {}, () => startEditing(page), {
          variant: "first",
        }),
      );
      const card = page.locator('[data-panel-id="p1"]');
      for (let round = 0; round < 3; round++) {
        const variant = round === 0 ? "first" : "again";
        const title = await card.locator(".panel-card__title").boundingBox();
        if (title === null) throw new Error("no title");
        const right = round % 2 === 0;
        await drag(
          page,
          "Drag a panel",
          { x: title.x + 8, y: title.y + 8 },
          { x: right ? 420 : -420, y: right ? 160 : -160 },
          variant,
        );
        await rest(page);
        const corner = await card.locator(".panel-card__resize").boundingBox();
        if (corner === null) throw new Error("no corner");
        await drag(
          page,
          "Resize a panel",
          { x: corner.x + 8, y: corner.y + 8 },
          { x: right ? 160 : -160, y: right ? 80 : -80 },
          variant,
        );
        await rest(page);
      }
      await page.context().close();
    });
  }
});

test("selecting a panel while editing", async ({ browser }) => {
  test.skip(PHONE, "a phone shows one column");
  await attempt(PART, "Select a panel", async () => {
    const page = await open(browser, `/dashboards/${readSeed().wideId}`);
    await rest(page);
    await startEditing(page);
    await rest(page);
    for (let round = 0; round < ROUNDS; round++) {
      const id = round % 2 === 0 ? "p2" : "p1";
      const title = page.locator(`[data-panel-id="${id}"] h2`).first();
      took(
        PART,
        await measure(
          page,
          "Select a panel (20 panels)",
          {
            css: `[data-panel-id="${id}"] .panel-card--selected, .panel-card--selected[data-panel-id="${id}"]`,
          },
          () => title.click(),
        ),
      );
      await rest(page);
    }
    await page.context().close();
  });
});

test("where the main area stands while the panel editor opens", async ({ browser }) => {
  test.skip(PHONE, "the layout of a wide window");
  await attempt(PART, "Main area", async () => {
    const page = await open(browser, `/dashboards/${readSeed().wideId}`);
    const card = page.locator('[data-panel-id="p6"]');
    await card.scrollIntoViewIfNeeded();
    await card.locator("h2").first().hover();
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      const look = () => {
        const box = document.getElementById("main")?.getBoundingClientRect();
        const now = [box?.x, box?.y, box?.width, box?.height].join(" ");
        if (seen.at(-1) !== now) seen.push(now);
        requestAnimationFrame(look);
      };
      look();
    });
    await page
      .getByRole("button", { name: t("dashboards.panel.menuNamed", { title: "Panel 6" }) })
      .click();
    await page
      .getByRole("menuitem", { name: t("dashboards.panel.editNamed", { title: "Panel 6" }) })
      .click();
    await page.locator(".panel-editor .cm-content").waitFor();
    await rest(page);
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    process.stdout.write(`snappy: main area, each place it had: ${seen.join(" | ")}\n`);
    await page.context().close();
  });
});

test("the panel editor and its options", async ({ browser }) => {
  const seed = readSeed();
  for (let fresh = 0; fresh < 5; fresh++) {
    await attempt(PART, "Panel editor", async () => {
      const page = await open(browser, `/dashboards/${seed.wideId}`);
      await rest(page);
      const card = page.locator('[data-panel-id="p6"]');
      for (let round = 0; round < 3; round++) {
        await card.scrollIntoViewIfNeeded();
        await card.locator("h2").first().hover();
        await card
          .getByRole("button", { name: t("dashboards.panel.menuNamed", { title: "Panel 6" }) })
          .click();
        const edit = page.getByRole("menuitem", {
          name: t("dashboards.panel.editNamed", { title: "Panel 6" }),
        });
        await edit.waitFor();
        took(
          PART,
          await measure(
            page,
            "Open the panel editor",
            { css: ".panel-editor .cm-content" },
            () => edit.click(),
            { variant: round === 0 ? "first" : "again" },
          ),
        );
        if (round === 0) await options(page);
        await page.locator(".panel-editor__back").click();
        const leave = page
          .locator('[role="dialog"], [role="alertdialog"], dialog[open]')
          .getByRole("button", { name: /^(Leave|Discard)/ })
          .first();
        await Promise.race([leave.waitFor(), card.waitFor()]);
        if (await leave.isVisible()) await leave.click();
        await card.waitFor();
        await rest(page);
      }
      await page.context().close();
    });
  }
});

/** Checkboxes, choices side by side and text fields of the options pane, each changed once. */
async function options(page: Page) {
  const pane = page.locator(".options-pane");
  if (!(await pane.isVisible())) return;
  const label = (node: Element) =>
    (
      node.getAttribute("aria-label") ??
      (node as HTMLInputElement).labels?.[0]?.textContent ??
      document.getElementById(node.getAttribute("aria-labelledby")?.split(" ")[0] ?? "")
        ?.textContent ??
      "?"
    )
      .trim()
      .slice(0, 40);
  const closed = pane
    .locator(
      '.option-group > :first-child button[aria-expanded="false"], .option-group > button[aria-expanded="false"]',
    )
    .filter({ visible: true });
  for (let i = 0; i < 6 && (await closed.count()) > 0; i++) {
    await closed.first().click();
  }
  await rest(page);
  const fields = pane
    .locator('input[type="checkbox"]:not(:disabled), input[role="switch"]:not(:disabled)')
    .filter({ visible: true });
  for (let i = 0; i < Math.min(6, await fields.count()); i++) {
    await attempt(PART, "Option: a checkbox", async () => {
      const field = fields.nth(i);
      const name = await field.evaluate(label);
      took(
        PART,
        await measure(page, "Option: a checkbox", {}, () => field.click({ force: true }), {
          variant: name,
        }),
      );
    });
  }
  const choices = pane
    .locator('.options-pane__list [role="radio"][aria-checked="false"]:not(:disabled)')
    .filter({ visible: true });
  for (let i = 0; i < Math.min(5, await choices.count()); i++) {
    await attempt(PART, "Option: one of a few", async () => {
      const field = choices.nth(i);
      const name = await field.evaluate(label);
      took(
        PART,
        await measure(page, "Option: one of a few", {}, () => field.click(), { variant: name }),
      );
    });
  }
  const texts = pane
    .locator('input[type="text"], input:not([type]), input[type="number"]')
    .filter({ visible: true });
  for (let i = 0; i < Math.min(4, await texts.count()); i++) {
    await attempt(PART, "Option: a key in a field", async () => {
      const field = texts.nth(i);
      const name = await field.evaluate(label);
      await field.click();
      for (const key of "123") {
        took(
          PART,
          await measure(page, "Option: a key in a field", {}, () => page.keyboard.type(key), {
            variant: name,
            event: "keydown",
            limit: 3_000,
          }),
        );
      }
    });
  }
  // The code editor of the query.
  await attempt(PART, "Query editor", async () => {
    await page.locator(".panel-editor .cm-content").first().click();
    await page.keyboard.press("End");
    for (const key of " AND amount >= 0") {
      const sample = await measure(
        page,
        "A key in the query editor",
        {},
        () => page.keyboard.type(key),
        { event: "keydown", quiet: 60, limit: 400 },
      );
      keep(PART, { ...sample, requests: [], busy: [] });
    }
  });
  // Last, since it changes which options there are.
  await attempt(PART, "Panel type", async () => {
    const cards = pane.locator(".picker__card").filter({ visible: true });
    if ((await cards.count()) === 0) {
      await pane.locator('button[aria-expanded="false"]').first().click();
      await cards.first().waitFor();
    }
    for (const type of ["bar", "stat", "timeseries"]) {
      const card = pane.locator(`.picker__card:has(input[value="${type}"])`);
      took(
        PART,
        await measure(page, "Choose another panel type", {}, () => card.click(), { variant: type }),
      );
    }
  });
}

test("a table of 10,000 rows", async ({ browser }) => {
  const seed = readSeed();
  for (let fresh = 0; fresh < 5; fresh++) {
    await attempt(PART, "Long table", async () => {
      const page = await open(browser, `/dashboards/${seed.tableId}`);
      await rest(page);
      const heads = page.locator('[data-panel-id="p1"] thead button').filter({ visible: true });
      for (let round = 0; round < 3; round++) {
        took(
          PART,
          await measure(
            page,
            "Sort 10,000 rows (1,000 shown)",
            {},
            () => heads.nth(round % 2).click(),
            { variant: round === 0 ? "first" : "again" },
          ),
        );
      }
      const next = page
        .locator('[data-panel-id="p1"]')
        .getByRole("button", { name: /next/i })
        .first();
      if (await next.isVisible()) {
        for (let round = 0; round < 3; round++) {
          took(
            PART,
            await measure(page, "Next page of the table (1,000 rows)", {}, () => next.click(), {
              variant: round === 0 ? "first" : "again",
            }),
          );
        }
      }
      await page.context().close();
    });
  }
});
