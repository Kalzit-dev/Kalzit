import { type Locator, type Page, test } from "@playwright/test";
import { t } from "../support/i18n";
import { keep, measure, PHONE } from "./probe";
import { attempt, open, rest, took } from "./stage";

const FRESH = Number(process.env.SNAPPY_COLD ?? 6);
const AGAIN = 4;

const MENU = '[role="menu"]';
const DIALOG = '[role="dialog"]:not(.shell__sidebar), [role="alertdialog"], dialog[open]';
const LIST = '[role="listbox"]';

interface Overlay {
  name: string;
  path: string;
  open: (page: Page) => Locator;
  /** What shows. */
  shown: string;
  on?: "phone" | "wide";
}

const button = (key: string) => (page: Page) =>
  page
    .getByRole("button", { name: t(key), exact: true })
    .filter({ visible: true })
    .first();
const select = (key: string) => (page: Page) =>
  page
    .getByRole("combobox", { name: t(key), exact: true })
    .filter({ visible: true })
    .first();

const OVERLAYS: readonly Overlay[] = [
  {
    name: "Account menu",
    path: "/reports",
    open: (page) => page.locator(".user-button").filter({ visible: true }).first(),
    shown: MENU,
  },
  { name: "Help menu", path: "/reports", open: button("shell.top.help"), shown: MENU, on: "wide" },
  { name: "New menu", path: "/reports", open: button("shell.top.new"), shown: MENU, on: "wide" },
  {
    name: "Command palette",
    path: "/reports",
    open: (page) => page.locator(".top-bar__search"),
    shown: ".palette",
  },
  {
    name: "Navigation drawer",
    path: "/reports",
    open: (page) => page.locator(".top-bar__menu"),
    shown: '.shell[data-drawer="open"] .shell__sidebar',
    on: "phone",
  },
  {
    name: "Select: sort of dashboards",
    path: "/dashboards",
    open: select("dashboards.sort.label"),
    shown: LIST,
    on: "wide",
  },
  {
    name: "Select: tags of dashboards",
    path: "/dashboards",
    open: select("dashboards.tags.label"),
    shown: LIST,
    on: "wide",
  },
  {
    name: "Filter sheet of dashboards",
    path: "/dashboards",
    open: (page) =>
      page
        .locator("#main")
        .getByRole("button", { name: /^(Filter|Filters)/ })
        .filter({ visible: true })
        .first(),
    shown: DIALOG,
    on: "phone",
  },
  {
    name: "Import menu",
    path: "/dashboards",
    open: button("dashboards.import.menu"),
    shown: MENU,
    on: "wide",
  },
  {
    name: "Dialog: new dashboard",
    path: "/dashboards",
    open: button("dashboards.new"),
    shown: DIALOG,
  },
  {
    name: "Dialog: add member",
    path: "/admin/org/members",
    open: button("admin.members.add"),
    shown: DIALOG,
  },
  {
    name: "Select: role of a member",
    path: "/admin/org/members",
    open: (page) => page.locator('#main tbody [role="combobox"]').first(),
    shown: LIST,
    on: "wide",
  },
  {
    name: "Data source details",
    path: "/data-sources",
    open: (page) =>
      page
        .locator(
          '#main button[aria-expanded="false"][aria-label^="Details"], #main tbody button[aria-expanded="false"]',
        )
        .filter({ visible: true })
        .first(),
    shown: ".drawer, .ds-layout--drawer",
    on: "wide",
  },
];

for (const overlay of OVERLAYS) {
  if (overlay.on !== undefined && (overlay.on === "phone") !== PHONE) continue;
  test(`open and close: ${overlay.name}`, async ({ browser }) => {
    for (let fresh = 0; fresh < FRESH; fresh++) {
      await attempt("overlays", overlay.name, async () => {
        const page = await open(browser, overlay.path);
        try {
          const opener = overlay.open(page);
          await opener.waitFor();
          for (let turn = 0; turn < AGAIN; turn++) {
            const variant = turn === 0 ? "first" : "again";
            took(
              "overlays",
              await measure(
                page,
                `Open ${overlay.name}`,
                { css: overlay.shown },
                () => opener.click(),
                { variant, limit: 6_000 },
              ),
            );
            took(
              "overlays",
              await measure(
                page,
                `Close ${overlay.name}`,
                { gone: overlay.shown },
                () => page.keyboard.press("Escape"),
                {
                  variant,
                  event: "keydown",
                  limit: 3_000,
                },
              ),
            );
            await rest(page);
          }
        } finally {
          await page.context().close();
        }
      });
    }
  });
}

/** Types `text` as a person does; each key's Event Timing, and the wait after the last one. */
async function typing(page: Page, name: string, field: Locator, text: string, ready = {}) {
  await field.click();
  const keys: number[] = [];
  for (const [index, key] of [...text].entries()) {
    const last = index === text.length - 1;
    const sample = await measure(
      page,
      last ? `${name}: result after the last key` : name,
      last ? ready : {},
      () => page.keyboard.type(key),
      {
        event: "keydown",
        quiet: last ? 700 : 60,
        limit: last ? 10_000 : 400,
      },
    );
    if (last) took("overlays", sample);
    keep("overlays", { ...sample, name: `${name}: one key`, requests: [], busy: [] });
    keys.push(sample.inp);
  }
  process.stdout.write(`snappy: ${name}: keys ${keys.join(" ")}\n`);
}

const SEARCHES: { name: string; path: string; field: (page: Page) => Locator; text: string }[] = [
  {
    name: "Search dashboards",
    path: "/dashboards",
    field: (page) => page.getByRole("searchbox", { name: t("dashboards.search") }),
    text: "branch 21",
  },
  {
    name: "Search data sources",
    path: "/data-sources",
    field: (page) => page.locator("#main input[type=search]").first(),
    text: "house 3",
  },
  {
    name: "Search settings",
    path: "/admin/org/members",
    field: (page) => page.locator("#main input[type=search]").first(),
    text: "session",
  },
  {
    name: "Search alert rules",
    path: "/alerting",
    field: (page) => page.locator("#main input[type=search]").first(),
    text: "rule 14",
  },
  {
    name: "Search saved analyses",
    path: "/explore/saved",
    field: (page) => page.locator("#main input[type=search]").first(),
    text: "question 1",
  },
];

test("typing in search fields", async ({ browser }) => {
  for (const search of SEARCHES) {
    // A phone has no search over the settings.
    if (PHONE && search.name === "Search settings") continue;
    for (let round = 0; round < 5; round++) {
      await attempt("overlays", search.name, async () => {
        const page = await open(browser, search.path);
        try {
          const field = search.field(page).filter({ visible: true }).first();
          if (PHONE && !(await field.isVisible())) {
            // On a phone the search stands in the sheet behind the Filter button.
            await page
              .locator("#main")
              .getByRole("button", { name: /^Filter/ })
              .first()
              .click();
            await field.waitFor();
            await rest(page);
          }
          await typing(page, search.name, field, search.text);
        } finally {
          await page.context().close();
        }
      });
    }
  }
  for (let round = 0; round < 5; round++) {
    await attempt("overlays", "Command palette search", async () => {
      const page = await open(browser, "/reports");
      try {
        await page.locator(".top-bar__search").click();
        await rest(page);
        await typing(
          page,
          "Search in the command palette",
          page.locator(".palette input"),
          "branch 12",
        );
      } finally {
        await page.context().close();
      }
    });
  }
});

test("filters, tabs, display and switches", async ({ browser }) => {
  if (!PHONE) {
    await attempt("overlays", "Sort of dashboards", async () => {
      const page = await open(browser, "/dashboards");
      const sort = select("dashboards.sort.label")(page);
      for (let round = 0; round < 14; round++) {
        const value = round % 2 === 0 ? "title" : "updated";
        await sort.click();
        const option = page.locator(`${LIST} [role="option"][data-value="${value}"]`);
        await option.waitFor();
        await page.waitForTimeout(250);
        took(
          "overlays",
          await measure(
            page,
            "Choose a sort order (the select shows it)",
            { css: `[role="combobox"][value="${value}"]` },
            () => option.click(),
            { variant: round < 2 ? "first" : "again" },
          ),
        );
        await page.mouse.move(5, 5);
      }
      for (let round = 0; round < 14; round++) {
        const name = round % 2 === 0 ? "dashboards.display.tiles" : "dashboards.display.list";
        const choice = page.getByRole("radio", { name: t(name), exact: true });
        const label = page
          .locator(".dashboards-display")
          .getByText(t(name), { exact: true })
          .or(choice)
          .filter({ visible: true })
          .first();
        took(
          "overlays",
          await measure(
            page,
            "Cards or list of dashboards",
            {},
            () => label.click({ force: true }),
            { variant: round < 2 ? "first" : "again" },
          ),
        );
      }
      const folder = page.locator(".dashboards-side__entry");
      for (let round = 0; round < 12; round++) {
        took(
          "overlays",
          await measure(
            page,
            "Views beside the list (all, favorites)",
            {},
            () => folder.nth(round % 2 === 0 ? 1 : 0).click(),
            { variant: round < 2 ? "first" : "again" },
          ),
        );
      }
      await page.context().close();
    });
  }
  await attempt("overlays", "Tabs of members", async () => {
    const page = await open(browser, "/admin/org/members");
    const tabs = page.locator('#main [role="tab"]').filter({ visible: true });
    const count = await tabs.count();
    if (count < 2) throw new Error("no tabs here");
    for (let round = 0; round < 14; round++) {
      took(
        "overlays",
        await measure(page, "Tabs of members", {}, () => tabs.nth((round + 1) % 2).click(), {
          variant: round < 2 ? "first" : "again",
        }),
      );
    }
    await page.context().close();
  });
  await attempt("overlays", "Switch in settings", async () => {
    const page = await open(browser, "/admin/server/appearance");
    const one = page.locator('#main [role="switch"]:not([aria-disabled="true"])').first();
    await one.waitFor();
    for (let round = 0; round < 14; round++) {
      const next = !(await one.isChecked());
      took(
        "overlays",
        await measure(
          page,
          "Switch in settings (it shows the new state)",
          { css: next ? '#main [role="switch"]:checked' : '#main [role="switch"]:not(:checked)' },
          () => one.click({ force: true }),
          { variant: round < 2 ? "first" : "again" },
        ),
      );
      const flipped = await one.isChecked();
      keep("overlays", { name: "Switch flipped", variant: "check", flipped: flipped === next });
    }
    await page.context().close();
  });
});
