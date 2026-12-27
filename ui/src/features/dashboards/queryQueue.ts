/**
 * The queue of panel queries. A dashboard with twenty panels would otherwise start twenty
 * requests at once; browsers allow six connections per host over HTTP/1.1, so anything above that
 * only queues inside the browser, where it cannot be cancelled and where a save waits behind it.
 * Waiting here instead means a query whose panel went away (navigation, a new time range) is
 * dropped before it is sent, and the page decides which panel goes next:
 *
 * - panels on screen before those off screen, read when a place is free, so scrolling counts;
 * - then the source with the fewest running queries, so a slow source does not hold up the others;
 * - then first come, first served.
 *
 * Once panels of several sources are at work, one source never takes the last place: the next
 * refresh of a fast source finds a place while a slow source still runs.
 */

/**
 * Panel queries at once over HTTP/1.1: one less than the browsers' six connections per host, so a
 * save, a variable's options or a page of the app never waits for a panel.
 */
export const PANEL_QUERY_CONCURRENCY = 5;

/**
 * Over HTTP/2 and later all requests share one connection; the server's own limit of queries per
 * person (`MAX_PARALLEL_QUERIES_PER_USER`) is what is left.
 */
export const PANEL_QUERY_CONCURRENCY_SHARED = 8;

/** After this long in the queue a panel off screen counts as one on screen, so it runs at all. */
export const OFF_SCREEN_WAIT_MS = 30_000;

export interface QueueOptions {
  signal?: AbortSignal | undefined;
  /** The data sources the task asks. */
  sources?: readonly string[] | undefined;
  /** Whether its panel is on screen now; absent: it counts as on screen. */
  onScreen?: (() => boolean) | undefined;
}

interface Waiting {
  start: () => void;
  cancel: () => void;
  sources: readonly string[];
  onScreen: (() => boolean) | undefined;
  since: number;
}

export interface Limiter {
  /** Starts the task when a place is free; tasks added in one go are looked at together. */
  run: <T>(task: () => Promise<T>, options?: QueueOptions) => Promise<T>;
  /** Tasks running now and waiting, for tests and diagnostics. */
  stats: () => { active: number; waiting: number };
}

/** A limiter of `places` tasks at once; a function is read each time a place is given. */
export function createLimiter(
  places: number | (() => number),
  now: () => number = () => performance.now(),
): Limiter {
  let active = 0;
  let planned = false;
  let queue: Waiting[] = [];
  /** Running tasks per source. */
  const running = new Map<string, number>();
  /** The sources seen since the queue was last empty and idle. */
  const known = new Set<string>();

  const busiest = (item: Waiting) =>
    item.sources.reduce((most, source) => Math.max(most, running.get(source) ?? 0), 0);

  /** The waiting task to start next, if one may start. */
  function choose(): Waiting | undefined {
    const max = typeof places === "number" ? places : places();
    if (active >= max) return undefined;
    const perSource = known.size > 1 ? Math.max(1, max - 1) : max;
    const at = now();
    let best: { item: Waiting; offScreen: boolean; busy: number } | undefined;
    for (const item of queue) {
      const busy = busiest(item);
      if (busy >= perSource) continue;
      const offScreen =
        item.onScreen !== undefined && at - item.since < OFF_SCREEN_WAIT_MS && !item.onScreen();
      if (
        best === undefined ||
        (best.offScreen && !offScreen) ||
        (best.offScreen === offScreen && busy < best.busy)
      ) {
        best = { item, offScreen, busy };
      }
    }
    return best?.item;
  }

  function count(sources: readonly string[], change: 1 | -1) {
    active += change;
    for (const source of sources) {
      const left = (running.get(source) ?? 0) + change;
      if (left > 0) running.set(source, left);
      else running.delete(source);
    }
  }

  function next() {
    planned = false;
    for (let item = choose(); item !== undefined; item = choose()) {
      const chosen = item;
      queue = queue.filter((waiting) => waiting !== chosen);
      chosen.start();
    }
    forget();
  }

  function forget() {
    if (active === 0 && queue.length === 0) known.clear();
  }

  // The panels of a dashboard ask one after another in the same turn: they are looked at once all
  // of them are here, or the first ones would take every place whatever they are.
  function plan() {
    if (planned) return;
    planned = true;
    queueMicrotask(next);
  }

  function run<T>(task: () => Promise<T>, options: QueueOptions = {}): Promise<T> {
    const { signal, onScreen } = options;
    const sources = [...new Set(options.sources ?? [])];
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted === true) {
        reject(signal.reason);
        return;
      }
      const item: Waiting = {
        sources,
        onScreen,
        since: now(),
        start: () => {
          signal?.removeEventListener("abort", onAbort);
          count(sources, 1);
          task()
            .then(resolve, reject)
            .finally(() => {
              count(sources, -1);
              next();
            });
        },
        cancel: () => reject(signal?.reason),
      };
      function onAbort() {
        if (!queue.includes(item)) return;
        queue = queue.filter((waiting) => waiting !== item);
        item.cancel();
        forget();
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      for (const source of sources) known.add(source);
      queue.push(item);
      plan();
    });
  }

  return { run, stats: () => ({ active, waiting: queue.length }) };
}

/** How many panel queries may run at once, by the protocol this page was loaded with. */
export function panelQueryPlaces(): number {
  // Not every engine (and no test DOM) lists the page's own load; then HTTP/1.1 is assumed.
  const [page] =
    typeof performance.getEntriesByType === "function"
      ? (performance.getEntriesByType("navigation") as PerformanceNavigationTiming[])
      : [];
  return /^h[23]/.test(page?.nextHopProtocol ?? "")
    ? PANEL_QUERY_CONCURRENCY_SHARED
    : PANEL_QUERY_CONCURRENCY;
}

export const panelQueries = createLimiter(panelQueryPlaces);
