import type { Page } from "@playwright/test";
import type { World } from "../support/test";
import type { Crawl, Ready } from "./fixtures";
import type { Extras, SweepPage } from "./pages";
import type { Finding } from "./ratchet";
import { type CrawlTarget, ownerOf } from "./routeList";
import { type Batch, type Cell, cellKey } from "./select";

/**
 * Runs a batch of the crawl (select.ts): opens each address in the batch's variant and state and
 * hands the page to the detectors. Detectors S4 and later add their checks here; this step has
 * one, `reach`, which proves the ratchet: a page that does not reach its state, or lands on
 * another route, is a finding.
 */

/** A check of a page state; the page holds still, the detector only reads it. */
export interface Detector {
  id: string;
  inspect(page: Page, cell: Cell): Promise<Omit<Finding, "detector" | "cell">[]>;
}

/** The smoke detector: the page reached its state at its own route. */
export const REACH = "reach";

/** The first line of an error, without the run's addresses and ids. */
export function firstLine(error: unknown): string {
  return ((error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "").slice(
    0,
    300,
  );
}

/** What the sweep's page list knows of an address: its ready check and its prepared answers. */
export interface PageHelp {
  ready?: Ready;
  prepare?: (page: Page) => Promise<void>;
}

/**
 * The sweep's ready checks and prepared answers by address (sweep/pages.ts): the first page of
 * the list with exactly the address, so a route the sweep already knows how to wait for is
 * waited for the same way.
 */
export function pageHelp(
  pages: readonly SweepPage[],
  world: World,
  extras: Extras,
  language: "de" | "en",
): (path: string) => PageHelp {
  const byPath = new Map<string, SweepPage>();
  for (const page of pages) {
    const path = page.path(world, extras);
    if (!byPath.has(path)) byPath.set(path, page);
  }
  return (path) => {
    const page = byPath.get(path);
    if (page === undefined) return {};
    const prepare = page.prepare;
    return {
      ready: (opened) => page.ready(opened, world, language),
      ...(prepare === undefined ? {} : { prepare: (opened: Page) => prepare(opened, world) }),
    };
  };
}

/**
 * Crawls a batch. `targets` holds the batch's routes with real addresses (the batch was made
 * before the seed existed), by key; `patterns` every route pattern, to tell where a page landed.
 */
export async function crawlBatch(
  crawl: Crawl,
  batch: Batch,
  targets: ReadonlyMap<string, CrawlTarget>,
  patterns: readonly string[],
  help: (path: string) => PageHelp,
  detectors: readonly Detector[],
): Promise<{ findings: Finding[]; cells: Set<string> }> {
  const findings: Finding[] = [];
  const cells = new Set<string>();
  for (const planned of batch.targets) {
    const target = targets.get(planned.key);
    const cell: Cell = { target: target ?? planned, variant: batch.variant, state: batch.state };
    const key = cellKey(cell);
    cells.add(key);
    const reach = (check: string, element: string, detail: string) =>
      findings.push({ detector: REACH, cell: key, check, element, detail });
    if (target === undefined) {
      reach("no-address", "", "the route has no address with the seeded records");
      continue;
    }
    const { ready, prepare } = help(target.path);
    let opened: Awaited<ReturnType<Crawl["open"]>>;
    try {
      opened = await crawl.open(target, batch.state, ready, prepare);
    } catch (error) {
      reach("not-reached", "", firstLine(error));
      continue;
    }
    try {
      const landed = new URL(opened.page.url()).pathname;
      const owner =
        ownerOf(landed, patterns) ??
        patterns.find((pattern) => pattern.endsWith("/$") && landed === pattern.slice(0, -2));
      if (owner !== target.pattern) {
        // The route it landed on names the finding; the address with its ids is the detail.
        reach("landed-elsewhere", owner ?? "(no route)", landed);
      }
      for (const detector of detectors) {
        for (const finding of await detector.inspect(opened.page, cell)) {
          findings.push({ ...finding, detector: detector.id, cell: key });
        }
      }
    } finally {
      await opened.close();
    }
  }
  return { findings, cells };
}
