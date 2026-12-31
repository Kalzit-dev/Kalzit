import { existsSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { type BrowserContext, type Page, test } from "@playwright/test";
import { SQL } from "../support/api";
import { t } from "../support/i18n";
import { fillQuery, startEditing } from "../support/ui";
import { keep, measure } from "./probe";
import { ROWS, readSeed } from "./seed";
import { attempt, open, rest } from "./stage";

/**
 * Not timings but causes, with the build of vite.config.ts: which components React draws per
 * action and how many of them got nothing new, which functions take the time, and every
 * transition and animation that runs with its duration.
 */
const DIST = resolve(import.meta.dirname, "..", "..", "dist-profile");
const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
};

/** Serves the profiling build in place of the one in the program. */
async function profiled(context: BrowserContext): Promise<void> {
  await context.route("**/*", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.resourceType() === "document") {
      const response = await route.fetch();
      const body = readFileSync(join(DIST, "index.html"), "utf8").replaceAll('="./', '="/');
      const headers = { ...response.headers() };
      delete headers["content-encoding"];
      delete headers["content-length"];
      return route.fulfill({ status: 200, headers, body });
    }
    const file = join(DIST, pathname);
    if (!pathname.startsWith("/api") && pathname !== "/" && existsSync(file)) {
      return route.fulfill({
        body: readFileSync(file),
        contentType: TYPES[extname(file)] ?? "application/octet-stream",
      });
    }
    return route.continue();
  });
  await context.addInitScript(installCensus);
}

function installCensus(): void {
  interface Fiber {
    tag: number;
    flags: number;
    type: unknown;
    child: Fiber | null;
    sibling: Fiber | null;
    alternate: Fiber | null;
    memoizedProps: Record<string, unknown> | null;
    memoizedState: unknown;
    actualDuration?: number;
  }
  const own = window as unknown as {
    __census: {
      count: boolean;
      commits: number;
      drawn: Map<string, [number, number, number]>;
      moves: Map<string, number>;
    };
    __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown;
  };
  own.__census = { count: false, commits: 0, drawn: new Map(), moves: new Map() };
  const nameOf = (type: unknown): string => {
    const one = type as { displayName?: string; name?: string; render?: unknown; type?: unknown };
    return (
      one.displayName ??
      (one.name || (one.render ? nameOf(one.render) : one.type ? nameOf(one.type) : "?"))
    );
  };
  const same = (a: Record<string, unknown> | null, b: Record<string, unknown> | null) => {
    if (a === b) return true;
    if (a === null || b === null) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
  };
  let previous = new WeakSet<Fiber>();
  own.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberUnmount: () => undefined,
    onPostCommitFiberRoot: () => undefined,
    onCommitFiberRoot: (_id: number, root: { current: Fiber }) => {
      const census = own.__census;
      if (census.count) census.commits += 1;
      const seen = new WeakSet<Fiber>();
      const stack: Fiber[] = [root.current];
      while (stack.length > 0) {
        const fiber = stack.pop() as Fiber;
        seen.add(fiber);
        if (
          census.count &&
          [0, 1, 11, 14, 15].includes(fiber.tag) &&
          (fiber.flags & 1) !== 0 &&
          !previous.has(fiber)
        ) {
          const row = census.drawn.get(nameOf(fiber.type)) ?? [0, 0, 0];
          let children = 0;
          for (let child = fiber.child; child !== null; child = child.sibling)
            children += child.actualDuration ?? 0;
          row[0] += 1;
          if (
            fiber.alternate !== null &&
            same(fiber.memoizedProps, fiber.alternate.memoizedProps)
          ) {
            // Same props as before: drawn for its own state or a context.
            row[1] += 1;
          }
          row[2] += Math.max(0, (fiber.actualDuration ?? 0) - children);
          census.drawn.set(nameOf(fiber.type), row);
        }
        if (fiber.sibling !== null) stack.push(fiber.sibling);
        if (fiber.child !== null) stack.push(fiber.child);
      }
      previous = seen;
    },
  };
  const move = (event: Event) => {
    const element = event.target as Element;
    if (!(element instanceof Element)) return;
    const what = (event as TransitionEvent).propertyName ?? (event as AnimationEvent).animationName;
    for (const animation of element.getAnimations()) {
      const timing = animation.effect?.getComputedTiming();
      const label =
        (animation as CSSTransition).transitionProperty ??
        (animation as CSSAnimation).animationName;
      if (timing === undefined || label !== what) continue;
      const key = `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").split(" ")[0]} | ${label} | ${Number(timing.duration)} ms${timing.iterations === Infinity ? ", without end" : ""} | delay ${timing.delay}`;
      own.__census.moves.set(key, (own.__census.moves.get(key) ?? 0) + 1);
    }
  };
  document.addEventListener("transitionrun", move, { capture: true });
  document.addEventListener("animationstart", move, { capture: true });
}

interface ProfileNode {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number };
  children?: number[];
}

/** Runs an action with the counters and the processor profile on, and keeps both. */
async function census(
  page: Page,
  name: string,
  act: () => Promise<unknown>,
  event: "pointerdown" | "keydown" = "pointerdown",
) {
  await page.evaluate(() => {
    const own = (
      window as unknown as {
        __census: { count: boolean; commits: number; drawn: Map<string, unknown> };
      }
    ).__census;
    own.count = true;
    own.commits = 0;
    own.drawn.clear();
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  const sample = await measure(page, name, {}, act, { event, quiet: 500 });
  const { profile } = (await cdp.send("Profiler.stop")) as {
    profile: { nodes: ProfileNode[]; samples?: number[]; timeDeltas?: number[] };
  };
  await cdp.detach();
  const own = new Map<number, number>();
  for (const [i, id] of (profile.samples ?? []).entries()) {
    own.set(id, (own.get(id) ?? 0) + (profile.timeDeltas?.[i] ?? 0) / 1000);
  }
  const functions = new Map<string, number>();
  const whole = new Map<string, number>();
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const label = (node: ProfileNode) =>
    `${node.callFrame.functionName || "(anonymous)"} ${node.callFrame.url.split("/").pop() ?? ""}:${node.callFrame.lineNumber + 1}`;
  const walk = (node: ProfileNode, above: Set<string>): number => {
    const mine = own.get(node.id) ?? 0;
    const key = label(node);
    functions.set(key, (functions.get(key) ?? 0) + mine);
    const inside = new Set(above).add(key);
    let total = mine;
    for (const child of node.children ?? []) {
      const next = byId.get(child);
      if (next !== undefined) total += walk(next, inside);
    }
    if (!above.has(key)) whole.set(key, (whole.get(key) ?? 0) + total);
    return total;
  };
  if (profile.nodes[0] !== undefined) walk(profile.nodes[0], new Set());
  const top = (map: Map<string, number>, count: number) =>
    [...map]
      .filter(([key]) => !/^\((idle|program|root)\)/.test(key))
      .sort((a, b) => b[1] - a[1])
      .slice(0, count)
      .map(([key, ms]) => `${ms.toFixed(1)} ${key}`);
  const drawn = await page.evaluate(() => {
    const census = (
      window as unknown as {
        __census: { count: boolean; commits: number; drawn: Map<string, [number, number, number]> };
      }
    ).__census;
    census.count = false;
    return { commits: census.commits, rows: [...census.drawn] };
  });
  const sum = (index: 0 | 1 | 2) => drawn.rows.reduce((total, [, row]) => total + row[index], 0);
  keep("census", {
    name,
    variant: "census",
    commits: drawn.commits,
    components: sum(0),
    sameProps: sum(1),
    reactMs: Math.round(sum(2)),
    longest: sample.longest,
    drawn: drawn.rows
      .sort((a, b) => b[1][0] - a[1][0])
      .slice(0, 25)
      .map(([key, row]) => `${key} ${row[0]} (same props ${row[1]}, ${row[2].toFixed(1)} ms)`),
    slowest: [...drawn.rows]
      .sort((a, b) => b[1][2] - a[1][2])
      .slice(0, 12)
      .map(([key, row]) => `${key} ${row[2].toFixed(1)} ms (${row[0]})`),
    self: top(functions, 25),
    whole: top(whole, 60),
  });
  process.stdout.write(
    `snappy: census ${name}: ${drawn.commits} commits, ${sum(0)} components, ${sum(1)} with the same props, ${sum(2).toFixed(0)} ms in React\n`,
  );
}

test.skip(!existsSync(join(DIST, "index.html")), "needs `vite build -c e2e/snappy/vite.config.ts`");

test("what is drawn and what takes the time", async ({ browser }) => {
  const seed = readSeed();
  const moves = async (page: Page) => {
    const list = await page.evaluate(() => [
      ...(window as unknown as { __census: { moves: Map<string, number> } }).__census.moves,
    ]);
    for (const [what, count] of list) keep("census", { name: "motion", what, count });
  };
  const start = (path: string) => open(browser, path, { before: profiled });
  const link = (page: Page, path: string) =>
    page.locator(`a[href="${path}"]`).filter({ visible: true }).first();

  await attempt("census", "pages", async () => {
    const page = await start("/");
    for (const [name, path] of [
      ["Dashboards", "/dashboards"],
      ["Explore", "/explore"],
      ["Alerting", "/alerting"],
      ["Data sources", "/data-sources"],
      ["Administration", "/admin"],
      ["Admin: members", "/admin/org/members"],
      ["Start", "/"],
      ["Dashboards again", "/dashboards"],
      ["Dashboard with 20 panels", `/dashboards/${seed.wideId}`],
    ] as const) {
      await attempt("census", name, () =>
        census(page, `Go to ${name}`, () => link(page, path).click()),
      );
      await rest(page);
    }
    await attempt("census", "refresh", () =>
      census(page, "Refresh 20 panels", () =>
        page
          .getByRole("button", { name: t("dashboards.refresh"), exact: true })
          .first()
          .click(),
      ),
    );
    await attempt("census", "time", async () => {
      await census(page, "Open the time picker", () =>
        page.locator(".time-picker__button").first().click(),
      );
      await census(page, "Choose a time range", () =>
        page
          .getByRole("button", { name: t("dashboards.time.last1h"), exact: true })
          .first()
          .click(),
      );
    });
    await attempt("census", "edit", async () => {
      await census(page, "Edit mode on", () => startEditing(page));
      await rest(page);
      const title = await page.locator('[data-panel-id="p1"] .panel-card__title').boundingBox();
      if (title === null) throw new Error("no title");
      await census(page, "Drag a panel", async () => {
        await page.mouse.move(title.x + 8, title.y + 8);
        await page.mouse.down();
        for (let i = 1; i <= 40; i++)
          await page.mouse.move(title.x + 8 + i * 10, title.y + 8 + i * 3);
        await page.mouse.up();
      });
      const card = page.locator('[data-panel-id="p6"]');
      await card.locator("h2").first().hover();
      await census(page, "Open a panel's menu", () =>
        card
          .getByRole("button", { name: t("dashboards.panel.menuNamed", { title: "Panel 6" }) })
          .click(),
      );
      await census(page, "Open the panel editor", () =>
        page
          .getByRole("menuitem", { name: t("dashboards.panel.editNamed", { title: "Panel 6" }) })
          .click(),
      );
      await rest(page);
      const box = page
        .locator(".options-pane input[type=checkbox]:not(:disabled)")
        .filter({ visible: true })
        .first();
      await census(page, "Change an option", () => box.click({ force: true }));
    });
    await moves(page);
    await page.context().close();
  });
  await attempt("census", "lists", async () => {
    const page = await start("/dashboards");
    const search = page.getByRole("searchbox", { name: t("dashboards.search") });
    await search.click();
    await census(page, "A key in the dashboards' search", () => page.keyboard.type("b"), "keydown");
    await census(page, "Open the account menu", () => page.locator(".user-button").first().click());
    await page.keyboard.press("Escape");
    await census(page, "Open the command palette", () => page.locator(".top-bar__search").click());
    await census(page, "A key in the command palette", () => page.keyboard.type("b"), "keydown");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await census(page, "Collapse the sidebar", () =>
      page.locator(".shell__toggle").first().click(),
    );
    await census(page, "Open the dialog for a new dashboard", () =>
      page.getByRole("button", { name: t("dashboards.new"), exact: true }).click(),
    );
    await moves(page);
    await page.context().close();
  });
  await attempt("census", "members", async () => {
    const page = await start("/admin/org/members");
    await census(page, "Open a member's role", () =>
      page.locator('#main tbody [role="combobox"]').first().click(),
    );
    await page.keyboard.press("Escape");
    const field = page.locator("#main input[type=search]").first();
    await field.click();
    await census(page, "A key in the settings' search", () => page.keyboard.type("1"), "keydown");
    await moves(page);
    await page.context().close();
  });
  await attempt("census", "table", async () => {
    const page = await start(`/dashboards/${seed.tableId}`);
    await rest(page);
    await census(page, "Sort 10,000 rows", () =>
      page.locator('[data-panel-id="p1"] thead button').first().click(),
    );
    await page.context().close();
  });
  await attempt("census", "explore", async () => {
    const page = await start(`/explore?source=${seed.world.sourceId}`);
    const run = page
      .getByRole("button", { name: t("explore.run") })
      .filter({ visible: true })
      .first();
    await fillQuery(page, SQL.series);
    await rest(page);
    await census(page, "Run a query in Explore", () => run.click());
    await fillQuery(page, ROWS);
    await rest(page);
    await census(page, "Run 10,000 rows in Explore", () => run.click());
    await page.locator("#main .cm-content").first().click();
    await census(page, "A key in Explore's editor", () => page.keyboard.type(" "), "keydown");
    await moves(page);
    await page.context().close();
  });
  await attempt("census", "alerting", async () => {
    const page = await start("/alerting");
    const field = page.locator("#main input[type=search]").first();
    await field.click();
    await census(page, "A key in the rules' search", () => page.keyboard.type("1"), "keydown");
    await moves(page);
    await page.context().close();
  });
});
