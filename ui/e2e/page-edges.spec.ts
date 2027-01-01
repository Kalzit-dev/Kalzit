import type { Page } from "@playwright/test";
import { readRouteSeed } from "./support/routeSeed";
import { expect, signInOwner, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";
import { settle } from "./sweep/visit";

/**
 * One left and one right edge on every page (board FullWidth, frame 1): the header, the toolbar,
 * the content and the save bar start and end where the area beside the sidebar does. A page with
 * a column beside its content (folders, the sections of the settings) has them right of it.
 *
 * Every page the sweep opens is measured. The pages that still keep a width of their own stand in
 * ONE list below, with the part of the change that takes them out of it; an entry that is no
 * longer needed fails, so the list only gets shorter.
 */

const WIDTHS = [1280, 1920, 2560, 3440];

interface Exception {
  /** The address, without query and fragment. */
  path: RegExp;
  /** The part of the full width that brings the page to the edges. */
  part: 2 | 3;
  what: string;
}

const EXCEPTIONS: readonly Exception[] = [
  // Settings: sections in columns and the save bar.
  { path: /^\/account(\/|$)/, part: 2, what: "the account's sections" },
  {
    path: /^\/admin\/org\/(general|sharing|alerting|reports|ai|graph|plugins|apps|usage|transfer)$/,
    part: 2,
    what: "an organization's settings",
  },
  {
    path: /^\/admin\/server\/(?!(users|organizations|instances|audit)$)/,
    part: 2,
    what: "the server's settings and the pages of one person, organization or plugin",
  },
  { path: /^\/admin\/org\/(teams|roles)\/[^/]+$/, part: 2, what: "one team, one role" },
  // Forms and details.
  { path: /^\/data-sources\/(new|[^/]+)$/, part: 2, what: "a data source and its form" },
  { path: /^\/dashboards\/(import\/grafana|[^/]+\/import-report)$/, part: 2, what: "an import" },
  { path: /^\/alerting\/(rules|contact-points|policies)\/.+$/, part: 2, what: "alerting forms" },
  { path: /^\/reports\/(?!.*\/runs$).+$/, part: 2, what: "a report and its preview" },
  { path: /^\/dashboards\/[^/]+\/settings$/, part: 2, what: "a dashboard's settings" },
  // Text and conversations.
  { path: /^\/apps\/.+$/, part: 3, what: "an app that is not available" },
  { path: /^\/ask$/, part: 3, what: "the chat" },
  { path: /^\/$/, part: 3, what: "Start, which gets its own board" },
];

/** An address nothing answers has no page frame either. */
const NOTHING = "/this-page-does-not-exist";

/** Without a page frame: a canvas over the whole area (a dashboard, Explore, an app). */
const CANVAS =
  /^\/(explore|dashboards\/[^/]+(\/(panels|snapshots)\/.*)?|dashboards\/playlists\/.+\/play|apps\/.+)$/;

/** What has to reach both edges where it is drawn. */
const BLOCKS = [
  ".page__header",
  ".list-toolbar",
  "[data-list-room]",
  ".empty-state",
  ".dashboard-tiles",
  ".tool-cards",
  ".ds-kinds",
  ".save-bar",
].join(", ");

interface Measured {
  /** The page's frame against the area beside the sidebar, or null for a canvas. */
  frame: { left: number; right: number } | null;
  /** Blocks that do not reach an edge of their column, row actions that do not stand at its end. */
  short: string[];
  /** What starts before the left or ends after the right edge. */
  over: string[];
}

function measure(page: Page): Promise<Measured> {
  return page.evaluate((blocks) => {
    const inner = (el: Element) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        left: box.left + Number.parseFloat(style.paddingLeft),
        right: box.right - Number.parseFloat(style.paddingRight),
      };
    };
    const area =
      document.querySelector(".settings-main") ?? document.querySelector(".shell__content");
    const frame = document.querySelector(".settings-column, .page");
    if (area === null || frame === null) return { frame: null, short: [], over: [] };
    const edges = inner(area);
    const own = frame.getBoundingClientRect();
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`;
    const short: string[] = [];
    const over: string[] = [];
    // The nearest column a block stands in: its left edge may be right of a side column.
    const columnLeft = (el: Element) => {
      const side = el.closest(".browser__main");
      return side === null ? own.left : side.getBoundingClientRect().left;
    };
    for (const el of frame.querySelectorAll(blocks)) {
      const one = el.getBoundingClientRect();
      // The title's block ends where the page's actions begin: both together are the header, and
      // without actions the title's block is as long as its text.
      const header = el.matches(".page__header");
      const actions = header ? el.nextElementSibling?.getBoundingClientRect() : undefined;
      const shown = actions !== undefined && actions.width > 0;
      const end = shown ? actions.right : header ? own.right : one.right;
      const box = { left: one.left, right: end, width: one.width, height: one.height };
      if (box.width === 0 || box.height === 0) continue;
      // A list in a card, a dialog or another list ends where that ends.
      if (el.parentElement?.closest(`.card, dialog, [role=dialog], .admin-table-card, ${blocks}`))
        continue;
      if (Math.abs(box.right - own.right) > 1 || Math.abs(box.left - columnLeft(el)) > 1) {
        short.push(`${name(el)} ${Math.round(box.left)}-${Math.round(box.right)}`);
      }
      if (box.left < own.left - 1 || box.right > own.right + 1) over.push(name(el));
    }
    // The buttons of a row stand at the list's right edge, not at the start of a wide last column.
    for (const cell of frame.querySelectorAll("[data-columns] > tbody > tr > td:last-child")) {
      const buttons = [...cell.querySelectorAll("button, a")].filter(
        (one) => one.getBoundingClientRect().width > 0,
      );
      const last = Math.max(...buttons.map((one) => one.getBoundingClientRect().right));
      const end = cell.getBoundingClientRect().right;
      if (buttons.length > 0 && end - last > 32) {
        short.push(`row actions ${Math.round(end - last)} px before the edge of ${name(cell)}`);
      }
    }
    return {
      frame: { left: own.left - edges.left, right: edges.right - own.right },
      short,
      over,
    };
  }, BLOCKS);
}

const pathOf = (address: string) => address.split(/[?#]/)[0] ?? "";

test("every page's header, toolbar, content and save bar share the page's edges", async ({
  page,
}) => {
  test.setTimeout(15 * 60_000);
  await signInOwner(page);
  const { world, extras } = readRouteSeed();
  const wrong: string[] = [];
  const needed = new Set<Exception>();
  const met = new Set<Exception>();
  for (const one of SWEEP_PAGES) {
    if (one.signedOut === true) continue;
    // A tab of its own: what a page prepares (answers it holds) ends with it.
    const tab = await page.context().newPage();
    await tab.setViewportSize({ width: 1280, height: 900 });
    await one.prepare?.(tab, world);
    await tab.goto(one.path(world, extras));
    await one.ready(tab, world, "en");
    const path = pathOf(new URL(tab.url()).pathname);
    const exception = EXCEPTIONS.find((each) => each.path.test(path));
    if (exception !== undefined) met.add(exception);
    for (const width of WIDTHS) {
      await tab.setViewportSize({ width, height: 1000 });
      await settle(tab);
      const { frame, short, over } = await measure(tab);
      const said: string[] = [];
      if (frame === null) {
        if (!CANVAS.test(path) && path !== NOTHING) said.push("no page frame");
      } else {
        if (Math.abs(frame.left) > 1 || Math.abs(frame.right) > 1) {
          said.push(`the page ends ${Math.round(frame.right)} px before the right edge`);
        }
        if (short.length > 0) said.push(`not at both edges: ${short.join("; ")}`);
      }
      // Nothing sticks out of a page, whatever its width.
      if (over.length > 0)
        wrong.push(`${one.name} (${path}) at ${width}: over: ${over.join("; ")}`);
      if (said.length === 0) continue;
      if (exception !== undefined) needed.add(exception);
      else wrong.push(`${one.name} (${path}) at ${width}: ${said.join(", ")}`);
    }
    await tab.close();
  }
  for (const exception of EXCEPTIONS) {
    if (!met.has(exception)) wrong.push(`no page for the exception ${exception.path}`);
    else if (!needed.has(exception)) {
      wrong.push(`${exception.what} (${exception.path}) is at the edges: take it out of the list`);
    }
  }
  expect(wrong, wrong.join("\n")).toEqual([]);
});

/** Each column is at its narrowest where the columns begin (72rem of the list's own width). */
test("the accounts at 1160 px: no address and no word breaks", async ({ page }) => {
  await signInOwner(page);
  // One account with a long name, organization and address, as in a German company.
  await page.route(/\/api\/admin\/users(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    const body = (await answer.json()) as { items: Record<string, unknown>[] };
    const first = body.items[0];
    if (first !== undefined) {
      first.name = "Maria-Luise Kesselring";
      first.email = "maria.kesselring@basalt-operations.example";
      const orgs = first.orgs as Record<string, unknown>[] | undefined;
      if (orgs?.[0] !== undefined) orgs[0].name = "Basalt Operations Norddeutschland";
    }
    await route.fulfill({ response: answer, json: body });
  });
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto("/admin/server/users");
  const list = page.locator(".list--columns");
  await expect(list.getByText("maria.kesselring@basalt-operations.example")).toBeVisible();
  const ownWidth = () => page.locator("[data-list-room]").evaluate((area) => area.clientWidth);
  await page.setViewportSize({ width: 1920 + 1160 - (await ownWidth()), height: 1000 });
  await expect.poll(ownWidth).toBe(1160);
  await settle(page);
  const broken = await list.evaluate((node) => {
    const found: string[] = [];
    const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      for (const word of text.data.matchAll(/[^\s]+/g)) {
        // A hyphen is a good place to break, except in an address.
        const parts = word[0].includes("@") ? [word[0]] : word[0].split(/(?<=-)/);
        let at = word.index;
        for (const part of parts) {
          const range = document.createRange();
          range.setStart(text, at);
          range.setEnd(text, at + part.length);
          at += part.length;
          const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
          if (lines.size > 1) found.push(part);
        }
      }
    }
    return found;
  });
  expect(broken).toEqual([]);
});
