import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/**
 * How long a person waits after a click or a key: the probe runs in the page, starts its clock at
 * the event's own time stamp and looks at every frame until the page is at rest again. Nothing of
 * Playwright's own time is in the numbers.
 *
 * Per action: `first`, the frame that paints the first change after the input; `ready`, the first
 * frame that meets the action's condition (the menu is there, the list has its rows); `settled`,
 * the last change before the page stays quiet; `inp`, the browser's own Event Timing (8 ms steps);
 * long tasks, layout shifts, requests, and busy marks (skeletons, spinners) with how long each
 * showed.
 */
export interface Ready {
  /** The address the page has to be on. */
  path?: string;
  /** An element that is there. */
  css?: string;
  /** An element that is gone. */
  gone?: string;
  /** The main area holds at least this many elements and nothing in it is busy. */
  elements?: number;
}

export interface Sample {
  name: string;
  variant: string;
  first: number | null;
  ready: number | null;
  settled: number | null;
  inp: number;
  longest: number;
  /** The parts of long tasks over 50 ms, summed. */
  blocked: number;
  shift: number;
  shifted: string[];
  /** The longest gap between two frames. */
  gap: number;
  busy: { what: string; from: number; ms: number }[];
  requests: { url: string; kind: string; from: number; to: number }[];
  /** Requests one after the other: the longest run of which each started after the last ended. */
  series: number;
}

interface Snap {
  arm: (ready: Ready, event: string, quiet: number, limit: number) => void;
  done: Promise<Omit<Sample, "name" | "variant">>;
}
type Snapped = Window & { __snap: Snap };

/** Runs before the app's own scripts. */
export function installProbe(): void {
  performance.setResourceTimingBufferSize(20_000);
  let t0: number | null = null;
  let armed = false;
  let want: Ready = {};
  let waitFor = "pointerdown";
  let quiet = 300;
  let limit = 15_000;
  let armedAt = 0;
  let first: number | null = null;
  let ready: number | null = null;
  let changed: number | null = null;
  let last = 0;
  let lastFrame = 0;
  let gap = 0;
  let running = 0;
  let answered = 0;
  let finish: (value: Omit<Sample, "name" | "variant">) => void = () => {};
  const inputs: { from: number; ms: number }[] = [];
  const tasks: { from: number; ms: number }[] = [];
  const shifts: { from: number; value: number; what: string[] }[] = [];
  let marks = new Map<Element, { from: number; to: number; what: string }>();

  const send = window.fetch;
  window.fetch = (...args: Parameters<typeof fetch>) => {
    running += 1;
    const over = () => {
      running -= 1;
      answered = performance.now();
    };
    const answer = send.apply(window, args);
    answer.then(over, over);
    return answer;
  };

  const start = (event: Event) => {
    if (armed && t0 === null && event.type === waitFor) t0 = event.timeStamp;
  };
  for (const type of ["pointerdown", "click", "keydown"]) {
    window.addEventListener(type, start, { capture: true });
  }
  new MutationObserver((records) => {
    if (!armed || t0 === null) return;
    // An icon's own motion is no answer to a click.
    const real = records.some((record) => {
      const element =
        record.target instanceof Element ? record.target : record.target.parentElement;
      return element !== null && element.closest("svg") === null;
    });
    if (!real) return;
    last = performance.now();
    changed ??= last;
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      "class",
      "hidden",
      "value",
      "open",
      "inert",
      "aria-expanded",
      "aria-selected",
      "aria-checked",
      "aria-current",
      "aria-busy",
      "data-status",
      "data-drawer",
    ],
  });
  const watch = (type: string, take: (entry: PerformanceEntry) => void, more = {}) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(take)).observe({
        type,
        buffered: true,
        ...more,
      });
    } catch {
      // The browser does not know this entry type.
    }
  };
  watch(
    "event",
    (entry) => {
      if ((entry as PerformanceEventTiming).interactionId > 0) {
        inputs.push({ from: entry.startTime, ms: entry.duration });
      }
    },
    { durationThreshold: 16 },
  );
  watch("longtask", (entry) => tasks.push({ from: entry.startTime, ms: entry.duration }));
  watch("layout-shift", (entry) => {
    const shift = entry as PerformanceEntry & {
      value: number;
      sources?: {
        node: Node | null;
        previousRect: DOMRectReadOnly;
        currentRect: DOMRectReadOnly;
      }[];
    };
    const place = (box: DOMRectReadOnly) =>
      [box.x, box.y, box.width, box.height].map(Math.round).join(" ");
    shifts.push({
      from: entry.startTime,
      value: shift.value,
      what: (shift.sources ?? []).map((source) =>
        source.node instanceof Element
          ? `${source.node.tagName.toLowerCase()}.${source.node.getAttribute("class") ?? ""} (${place(source.previousRect)} > ${place(source.currentRect)})`
          : "text",
      ),
    });
  });

  const BUSY = '.skeleton-group, .icon--busy, [aria-busy="true"], .boot';
  const met = (): boolean => {
    if (want.path !== undefined && location.pathname !== want.path) return false;
    if (want.css !== undefined) {
      const shown = [...document.querySelectorAll(want.css)];
      if (!shown.some((element) => element.getClientRects().length > 0)) return false;
    }
    if (want.gone !== undefined && document.querySelector(want.gone) !== null) return false;
    if (want.elements !== undefined) {
      const main = document.getElementById("main");
      if (main === null || main.getElementsByTagName("*").length < want.elements) return false;
      const busy = [...main.querySelectorAll(BUSY)];
      if (busy.some((element) => element.getClientRects().length > 0)) return false;
    }
    return true;
  };
  const after = new MessageChannel();
  let painted: (() => void)[] = [];
  after.port1.onmessage = () => {
    const now = painted;
    painted = [];
    for (const run of now) run();
  };

  const frame = (now: number) => {
    if (!armed) return;
    requestAnimationFrame(frame);
    const at = performance.now();
    if (t0 !== null) {
      const origin = t0;
      if (lastFrame > origin) gap = Math.max(gap, now - lastFrame);
      lastFrame = now;
      if (first === null && changed !== null) {
        painted.push(() => {
          first ??= performance.now() - origin;
        });
      }
      if (ready === null && met()) {
        painted.push(() => {
          ready ??= performance.now() - origin;
        });
      }
      for (const element of document.querySelectorAll(BUSY)) {
        if (element.getClientRects().length === 0) continue;
        const mark = marks.get(element);
        if (mark !== undefined) mark.to = at;
        else {
          const what = element.getAttribute("class") ?? element.tagName.toLowerCase();
          marks.set(element, { from: at, to: at, what });
        }
      }
      if (painted.length > 0) after.port2.postMessage(null);
      // A page that is only awaited has had no input: its rest counts from now on.
      const rest = Math.max(last, answered, waitFor === "load" ? armedAt : origin);
      if (ready !== null && running === 0 && at - rest > quiet) end();
    }
    if (armed && at - armedAt > limit) end();
  };

  /** The most requests in a row of which each began after the one before had ended. */
  const inSeries = (list: { from: number; to: number }[]): number => {
    let count = 0;
    let free = Number.NEGATIVE_INFINITY;
    for (const request of [...list].sort((a, b) => a.to - b.to)) {
      if (request.from >= free) {
        count += 1;
        free = request.to;
      }
    }
    return count;
  };

  function end(): void {
    armed = false;
    const origin = t0 ?? armedAt;
    // Event Timing and long tasks are told a moment after their frame.
    setTimeout(() => {
      const own = tasks.filter((task) => task.from + task.ms > origin);
      const moved = shifts.filter((shift) => shift.from >= origin);
      const requests = performance
        .getEntriesByType("resource")
        .map((entry) => entry as PerformanceResourceTiming)
        .filter((entry) => entry.startTime >= origin)
        .map((entry) => ({
          url: entry.name.replace(location.origin, "").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID"),
          kind: entry.initiatorType,
          from: Math.round(entry.startTime - origin),
          to: Math.round(entry.responseEnd - origin),
        }));
      finish({
        first,
        ready,
        settled: last > origin ? last - origin : null,
        inp: Math.max(0, ...inputs.filter((one) => one.from >= origin - 1).map((one) => one.ms)),
        longest: Math.max(0, ...own.map((task) => task.ms)),
        blocked: own.reduce((sum, task) => sum + Math.max(0, task.ms - 50), 0),
        shift: moved.reduce((sum, one) => sum + one.value, 0),
        shifted: [...new Set(moved.flatMap((one) => one.what))].slice(0, 5),
        gap,
        busy: [...marks.values()].map((mark) => ({
          what: mark.what,
          from: Math.round(mark.from - origin),
          ms: Math.round(mark.to - mark.from + 16),
        })),
        requests,
        series: inSeries(requests),
      });
    }, 120);
  }

  const snap: Snap = {
    done: Promise.resolve() as never,
    arm: (nextWant, event, nextQuiet, nextLimit) => {
      want = nextWant;
      waitFor = event;
      quiet = nextQuiet;
      limit = nextLimit;
      t0 = event === "load" ? 0 : null;
      first = ready = changed = null;
      last = lastFrame = gap = answered = 0;
      marks = new Map();
      armedAt = performance.now();
      snap.done = new Promise((resolve) => {
        finish = resolve;
      });
      armed = true;
      requestAnimationFrame(frame);
    },
  };
  (window as unknown as Snapped).__snap = snap;
}

export interface MeasureOptions {
  variant?: string;
  /** What starts the clock. */
  event?: "pointerdown" | "click" | "keydown" | "load";
  quiet?: number;
  limit?: number;
}

/** Runs `act` and answers what the page did after its first input event. */
export async function measure(
  page: Page,
  name: string,
  ready: Ready,
  act: () => Promise<unknown>,
  options: MeasureOptions = {},
): Promise<Sample> {
  await page.evaluate(
    ([want, event, quiet, limit]) =>
      (window as unknown as Snapped).__snap.arm(want, event, quiet, limit),
    [ready, options.event ?? "pointerdown", options.quiet ?? 300, options.limit ?? 15_000] as const,
  );
  await act();
  const result = await page.evaluate(() => (window as unknown as Snapped).__snap.done);
  return { name, variant: options.variant ?? "warm", ...result };
}

/** The run's conditions: `<width>-<cpu>x`, with `-net` for a server 40 ms away. */
export const PROFILE = process.env.SNAPPY_PROFILE ?? "1280-1x";
export const PHONE = PROFILE.startsWith("390");
export const CPU = PROFILE.includes("4x") ? 4 : 1;
export const FAR = PROFILE.endsWith("-net");

const OUT = join(
  process.env.KALZIT_E2E_OUTPUT || join(import.meta.dirname, "..", ".output"),
  "snappy",
);

/** Keeps one line of the run, for `report.mjs`. */
export function keep(part: string, line: object): void {
  mkdirSync(OUT, { recursive: true });
  appendFileSync(
    join(OUT, `${part}-${PROFILE}.jsonl`),
    `${JSON.stringify({ profile: PROFILE, ...line })}\n`,
  );
}

/** The network and processor of the profile; the session must stay open. */
export async function conditions(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  if (CPU > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  if (FAR) {
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 40,
      downloadThroughput: (50 * 1024 * 1024) / 8,
      uploadThroughput: (20 * 1024 * 1024) / 8,
    });
  }
}
