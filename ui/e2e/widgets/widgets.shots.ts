import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type BrowserContext, type Page, type Route, test } from "@playwright/test";
import type { QueryResponse } from "../../src/api/generated/shapes";
import { Api, baseUrl, fixturesDir, OWNER_DE, unique } from "../support/api";
import { fulfillStream } from "../support/graphStream";
import { crowded, empty, TYPES, typical, WIDGETS_NOW, type WidgetCase, withUnits } from "./data";

/**
 * Pictures of every panel type for the design check of the widgets (docs/quality/ui/
 * widgets-092.md). One dashboard per type shows it large, middle, small and at the smallest size
 * the grid allows, with ordinary data, with many long names and with a unit and thresholds, and
 * in its states: loading, an empty answer, a failed query, a failed request and no query. Family
 * dashboards show all types side by side at one size. The answers are fixed (data.ts) and given
 * to the page here, so no data source runs; the pages are German and stand on a fixed clock.
 */

const OUT = join(import.meta.dirname, "..", ".output", "widgets");

interface Width {
  name: string;
  width: number;
  height: number;
  scale: number;
  phone: boolean;
}

const WIDTHS: readonly Width[] = [
  { name: "1280", width: 1280, height: 800, scale: 1, phone: false },
  { name: "2560", width: 2560, height: 1440, scale: 1, phone: false },
  { name: "390", width: 390, height: 844, scale: 2, phone: true },
];

const THEMES = ["light", "dark"] as const;

/** How a panel's query is answered. */
type Answer =
  | { kind: "results"; results: Record<string, unknown> }
  | { kind: "loading" }
  | { kind: "queryError" }
  | { kind: "requestError" };

interface Tile {
  id: string;
  title: string;
  description?: string;
  grid: { x: number; y: number; w: number; h: number };
  widget: WidgetCase;
  answer: Answer;
  /** Stored without a query: the card says that there is none. */
  noQuery?: boolean;
}

interface Board {
  name: string;
  tiles: Tile[];
  /** The tile the pointer rests on for the hover picture. */
  hover?: string;
}

const LONG_TITLE =
  "Auslastung der Rechenzentren Frankfurt am Main und Berlin im Vergleich zum Vorjahr";

const answered = (widget: WidgetCase): Answer => ({ kind: "results", results: widget.results });

/** One type in every size and state. */
function typeBoard(type: string): Board {
  const usual = typical(type);
  const many = crowded(type);
  const units = withUnits(type);
  const none = empty(type);
  const kinds: { key: string; word: string; widget: WidgetCase }[] = [
    { key: "typ", word: "Typisch", widget: usual },
    ...(units === undefined ? [] : [{ key: "uni", word: "Einheit und Schwellen", widget: units }]),
    { key: "cro", word: "Viele lange Namen", widget: many },
  ];
  const tiles: Tile[] = [
    {
      id: "typL",
      title: "Typisch, groß",
      description: "Umsatz der letzten sechs Stunden aus dem Kassensystem, alle fünf Minuten.",
      grid: { x: 0, y: 0, w: 12, h: 10 },
      widget: usual,
      answer: answered(usual),
    },
    {
      id: "croL",
      title: LONG_TITLE,
      grid: { x: 12, y: 0, w: 12, h: 10 },
      widget: many,
      answer: answered(many),
    },
  ];
  kinds.forEach((kind, index) => {
    tiles.push({
      id: `${kind.key}M`,
      title: `${kind.word}, mittel`,
      grid: { x: index * 8, y: 10, w: 8, h: 6 },
      widget: kind.widget,
      answer: answered(kind.widget),
    });
    tiles.push({
      id: `${kind.key}S`,
      title: `${kind.word}, klein`,
      grid: { x: index * 4, y: 16, w: 4, h: 4 },
      widget: kind.widget,
      answer: answered(kind.widget),
    });
    tiles.push({
      id: `${kind.key}T`,
      title: kind.word,
      grid: { x: 12 + index * 2, y: 16, w: 2, h: 2 },
      widget: kind.widget,
      answer: answered(kind.widget),
    });
  });
  tiles.push(
    {
      id: "typN",
      title: "Typisch, 3 x 3",
      grid: { x: 18, y: 16, w: 3, h: 3 },
      widget: usual,
      answer: answered(usual),
    },
    {
      id: "croN",
      title: LONG_TITLE,
      grid: { x: 21, y: 16, w: 3, h: 3 },
      widget: many,
      answer: answered(many),
    },
    {
      id: "load",
      title: "Lädt",
      grid: { x: 0, y: 20, w: 4, h: 5 },
      widget: usual,
      answer: { kind: "loading" },
    },
    {
      id: "none",
      title: "Leere Antwort",
      grid: { x: 4, y: 20, w: 5, h: 5 },
      widget: none,
      answer: answered(none),
    },
    {
      id: "qerr",
      title: "Abfrage schlägt fehl",
      grid: { x: 9, y: 20, w: 5, h: 5 },
      widget: usual,
      answer: { kind: "queryError" },
    },
    {
      id: "rerr",
      title: "Anfrage schlägt fehl",
      grid: { x: 14, y: 20, w: 5, h: 5 },
      widget: usual,
      answer: { kind: "requestError" },
    },
    {
      id: "noq",
      title: "Ohne Abfrage",
      grid: { x: 19, y: 20, w: 5, h: 5 },
      widget: usual,
      answer: { kind: "loading" },
      noQuery: true,
    },
  );
  return { name: `type-${type}`, tiles, hover: "typL" };
}

/** All types side by side: `per` tiles in a row, each `h` rows high. */
function family(
  name: string,
  per: number,
  h: number,
  tileOf: (type: string) => { widget: WidgetCase; answer: Answer } | undefined,
): Board {
  const w = 24 / per;
  const tiles: Tile[] = [];
  for (const type of TYPES) {
    const made = tileOf(type);
    if (made === undefined) continue;
    const index = tiles.length;
    tiles.push({
      id: `f${index}`,
      title: type,
      grid: { x: (index % per) * w, y: Math.floor(index / per) * h, w, h },
      ...made,
    });
  }
  return { name, tiles };
}

const BOARDS: readonly Board[] = [
  ...TYPES.map(typeBoard),
  family("family-typical", 4, 7, (type) => {
    const widget = typical(type);
    return { widget, answer: answered(widget) };
  }),
  family("family-crowded", 4, 7, (type) => {
    const widget = crowded(type);
    return { widget, answer: answered(widget) };
  }),
  family("family-units", 4, 7, (type) => {
    const widget = withUnits(type);
    return widget === undefined ? undefined : { widget, answer: answered(widget) };
  }),
  family("family-small", 6, 4, (type) => {
    const widget = typical(type);
    return { widget, answer: answered(widget) };
  }),
  family("family-tiny", 12, 2, (type) => {
    const widget = typical(type);
    return { widget, answer: answered(widget) };
  }),
  family("family-empty", 4, 5, (type) => {
    const widget = empty(type);
    return { widget, answer: answered(widget) };
  }),
  family("family-error", 4, 5, (type) => ({
    widget: typical(type),
    answer: { kind: "queryError" },
  })),
];

let sourceId = "";

test.beforeAll(async () => {
  const owner = await Api.signIn(OWNER_DE.email, OWNER_DE.password);
  try {
    sourceId = await owner.createSqliteSource(
      `${unique("Widgets")} ${Math.random().toString(36).slice(2, 8)}`,
      join(fixturesDir(), "sales.db"),
    );
  } finally {
    await owner.dispose();
  }
});

async function createBoard(board: Board): Promise<string> {
  const owner = await Api.signIn(OWNER_DE.email, OWNER_DE.password);
  try {
    return await owner.createDashboard({
      schemaVersion: 2,
      title: `Widgets: ${board.name}`,
      timeRange: { from: "now-6h", to: "now" },
      variables: [],
      panels: board.tiles.map((tile) => ({
        id: tile.id,
        type: tile.widget.type,
        title: tile.title,
        grid: tile.grid,
        ...(tile.description === undefined ? {} : { description: tile.description }),
        targets:
          tile.noQuery === true
            ? []
            : tile.widget.refIds.map((refId) => ({
                refId,
                datasourceId: sourceId,
                query: { sql: "SELECT 1" },
              })),
        transformations: tile.widget.transformations ?? [],
        options: tile.widget.options ?? {},
        fieldConfig: tile.widget.fieldConfig ?? {},
      })),
    });
  } finally {
    await owner.dispose();
  }
}

/** Counts the answers given, so the page can wait for all of them. */
interface Answers {
  given: number;
}

const QUERY_ERROR = {
  code: "datasource_error",
  reason: "source.connect_refused",
  message: "connection refused",
  params: { address: "127.0.0.1:5432" },
};

/** Answers every panel's query with the tile's fixed answer; a loading tile never gets one. */
async function fixedAnswers(context: BrowserContext, board: Board, answers: Answers) {
  const tiles = new Map(board.tiles.map((tile) => [tile.id, tile]));
  // Graph panels read their answer as a stream (support/graphStream.ts), the others in one piece.
  await context.route(/\/panels\/[^/]+\/query(\/stream)?(\?|$)/, async (route: Route) => {
    const path = new URL(route.request().url()).pathname;
    const id = /\/panels\/([^/]+)\/query/.exec(path)?.[1] ?? "";
    const give = (results: Record<string, unknown>) =>
      path.endsWith("/stream")
        ? fulfillStream(route, { results } as QueryResponse)
        : route.fulfill({ json: { results } });
    const tile = tiles.get(id);
    if (tile === undefined) {
      return route.fallback();
    }
    const answer = tile.answer;
    if (answer.kind === "loading") {
      // Left open: the card keeps its loading state for the picture.
      return;
    }
    answers.given += 1;
    if (answer.kind === "requestError") {
      return route.fulfill({
        status: 500,
        json: { error: { code: "internal", message: "internal error" } },
      });
    }
    if (answer.kind === "queryError") {
      return give(
        Object.fromEntries(tile.widget.refIds.map((refId) => [refId, { error: QUERY_ERROR }])),
      );
    }
    return give(answer.results);
  });
  // The map draws its offline outlines; no tile server is asked.
  await context.route(/\/api\/map(\?|$)/, (route) => route.fulfill({ json: { tiles: false } }));
}

/** Waits until the document stopped changing for a moment, at most `limit` ms. */
async function quiet(page: Page, limit = 8000): Promise<void> {
  await page.evaluate(async (limit) => {
    await document.fonts.ready;
    await new Promise<void>((done) => {
      let timer = setTimeout(finish, 500);
      const end = setTimeout(finish, limit);
      const observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(finish, 500);
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      });
      function finish() {
        clearTimeout(timer);
        clearTimeout(end);
        observer.disconnect();
        done();
      }
    });
  }, limit);
}

/**
 * Makes the window as tall as the page, so one picture holds the whole dashboard: the main area
 * scrolls inside the shell, which a full-page picture would cut.
 */
async function wholePage(page: Page, width: Width): Promise<number> {
  let height = width.height;
  for (let round = 0; round < 4; round += 1) {
    const more = await page.evaluate(() => {
      let most = 0;
      for (const element of [document.scrollingElement, ...document.querySelectorAll("*")]) {
        if (element === null) continue;
        const style = getComputedStyle(element);
        const scrolls =
          element === document.scrollingElement || /auto|scroll/.test(style.overflowY);
        // Only what scrolls the page: tables and lists inside a panel keep their own scroll.
        if (scrolls && element.closest("article") === null) {
          most = Math.max(most, element.scrollHeight - element.clientHeight);
        }
      }
      return most;
    });
    if (more <= 0) break;
    height = Math.min(height + more, 16_000);
    await page.setViewportSize({ width: width.width, height });
    await quiet(page, 3000);
  }
  return height;
}

/** Where each card lies in the picture, for cutting single tiles out of it later. */
async function cardBoxes(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("article.panel-card")].map((card) => {
      const box = card.getBoundingClientRect();
      return {
        title: card.querySelector("h2")?.textContent ?? "",
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
    }),
  );
}

async function shoot(context: BrowserContext, board: Board, width: Width, id: string) {
  const dir = join(OUT, width.name);
  mkdirSync(dir, { recursive: true });
  const expected = board.tiles.filter(
    (tile) =>
      tile.noQuery !== true && tile.answer.kind !== "loading" && tile.widget.refIds.length > 0,
  ).length;
  for (const theme of THEMES) {
    const answers: Answers = { given: 0 };
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await fixedAnswers(context, board, answers);
    const page = await context.newPage();
    try {
      await page.clock.setFixedTime(WIDGETS_NOW);
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: width.width, height: width.height });
      await page.goto(`${baseUrl()}/dashboards/${id}`);
      await page.locator("article").first().waitFor({ timeout: 30_000 });
      // Every panel asked and got its answer; then the drawing comes to rest.
      const deadline = Date.now() + 30_000;
      while (answers.given < expected && Date.now() < deadline) {
        await page.waitForTimeout(200);
      }
      await quiet(page);
      await wholePage(page, width);
      while (answers.given < expected && Date.now() < deadline) {
        await page.waitForTimeout(200);
      }
      await quiet(page);
      // Graph layouts and maps settle a little after the last change of the document.
      await page.waitForTimeout(2500);
      await page.mouse.move(0, 0);
      const name = `${board.name}--${theme}`;
      await page.screenshot({
        path: join(dir, `${name}.png`),
        animations: "disabled",
        caret: "hide",
        scale: width.phone ? "device" : "css",
      });
      writeFileSync(
        join(dir, `${name}.json`),
        JSON.stringify({ asked: answers.given, expected, cards: await cardBoxes(page) }, null, 1),
      );
      if (board.hover !== undefined && !width.phone && width.name === "1280") {
        await states(page, board, dir, name);
      }
    } finally {
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await page.close();
    }
  }
}

/** The card under the pointer, with keyboard focus on its menu, and with the menu open. */
async function states(page: Page, board: Board, dir: string, name: string) {
  const tile = board.tiles.find((candidate) => candidate.id === board.hover);
  if (tile === undefined) return;
  const card = page.getByRole("article", { name: tile.title, exact: true }).first();
  const box = await card.boundingBox();
  if (box === null) return;
  const clip = {
    x: Math.max(0, box.x - 24),
    y: Math.max(0, box.y - 24),
    width: box.width + 280,
    height: box.height + 200,
  };
  const picture = (state: string) =>
    page.screenshot({ path: join(dir, `${name}--${state}.png`), clip, caret: "hide" });
  try {
    await page.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.55);
    await page.waitForTimeout(600);
    await picture("hover");
    await page.mouse.move(0, 0);
    const buttons = card.locator(".panel-card__header button");
    const menu = buttons.last();
    if ((await buttons.count()) > 0) {
      await menu.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await page.waitForTimeout(300);
      await picture("focus");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(500);
      await picture("menu");
      await page.keyboard.press("Escape");
    }
  } catch (error) {
    // A card without these states (a menu that did not open) keeps its plain picture.
    writeFileSync(join(dir, `${name}--states.txt`), String(error));
  }
}

for (const width of WIDTHS) {
  test.describe(`width ${width.name}`, () => {
    test.use({
      viewport: { width: width.width, height: width.height },
      deviceScaleFactor: width.scale,
      isMobile: width.phone,
      hasTouch: width.phone,
    });
    for (const board of BOARDS) {
      test(`${board.name} at ${width.name}`, async ({ context }) => {
        const login = await context.request.post(`${baseUrl()}/api/auth/login`, {
          data: { email: OWNER_DE.email, password: OWNER_DE.password },
        });
        if (!login.ok()) {
          throw new Error(`sign in: ${login.status()} ${await login.text()}`);
        }
        const id = await createBoard(board);
        await shoot(context, board, width, id);
      });
    }
  });
}
