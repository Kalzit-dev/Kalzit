import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLimiter,
  OFF_SCREEN_WAIT_MS,
  PANEL_QUERY_CONCURRENCY,
  PANEL_QUERY_CONCURRENCY_SHARED,
  panelQueryPlaces,
  type QueueOptions,
} from "./queryQueue";

/** A limiter whose tasks run until the test ends them, with the names in the order they started. */
function played(places: number, now?: () => number) {
  const limiter = createLimiter(places, now);
  const started: string[] = [];
  const ends = new Map<string, () => void>();
  const add = (name: string, options?: QueueOptions) =>
    limiter.run(() => {
      started.push(name);
      return new Promise<void>((resolve) => ends.set(name, resolve));
    }, options);
  const end = async (...names: string[]) => {
    for (const name of names) ends.get(name)?.();
    await settled();
  };
  return { limiter, started, add, end };
}

/** Lets the queue look at what was added and at what ended. */
async function settled() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

const from = (source: string) => ({ sources: [source] });

describe("the queue of panel queries", () => {
  it("gives a fast source places at once though a slow one asked first", async () => {
    const { started, add, end } = played(5);
    for (let i = 0; i < 6; i += 1) void add(`slow${i}`, from("slow"));
    for (let i = 0; i < 4; i += 1) void add(`fast${i}`, from("fast"));
    await settled();
    expect(started).toEqual(["slow0", "fast0", "slow1", "fast1", "slow2"]);
    // The slow ones run on; every fast one gets through beside them.
    await end("fast0", "fast1");
    await end("fast2", "fast3");
    expect(started.filter((name) => name.startsWith("fast"))).toHaveLength(4);
  });

  it("keeps a place for panels of another source while they wait, also off screen", async () => {
    const { started, add } = played(5);
    for (let i = 0; i < 8; i += 1) void add(`slow${i}`, from("slow"));
    void add("below", { ...from("fast"), onScreen: () => false });
    await settled();
    expect(started).toEqual(["slow0", "slow1", "slow2", "slow3", "below"]);
  });

  it.each([5, 9])("frees that place once the others are done (%i slow ones)", async (count) => {
    const { started, limiter, add, end } = played(5);
    for (let i = 0; i < count; i += 1) void add(`slow${i}`, from("slow"));
    void add("fast0", from("fast"));
    void add("fast1", from("fast"));
    await settled();
    await end("fast0", "fast1");
    // Nothing of the fast source waits: all five places work for the slow one.
    expect(started.filter((name) => name.startsWith("slow"))).toHaveLength(5);
    expect(limiter.stats()).toEqual({ active: 5, waiting: count - 5 });
  });

  it("gives a source every place when no other source asks", async () => {
    const { started, limiter, add, end } = played(5);
    for (let i = 0; i < 6; i += 1) void add(`p${i}`, from("only"));
    await settled();
    expect(started).toHaveLength(5);
    await end("p0", "p1", "p2", "p3", "p4");
    await end("p5");
    expect(limiter.stats()).toEqual({ active: 0, waiting: 0 });
    // Another dashboard later: the source of the one before no longer counts.
    for (let i = 0; i < 5; i += 1) void add(`q${i}`, from("other"));
    await settled();
    expect(limiter.stats()).toEqual({ active: 5, waiting: 0 });
  });

  it("starts the panels on screen first, as they are when a place is free", async () => {
    const { started, add, end } = played(1);
    const shown = new Set(["b"]);
    for (const name of ["a", "b", "c", "d"]) void add(name, { onScreen: () => shown.has(name) });
    await settled();
    expect(started).toEqual(["b"]);
    // Scrolled meanwhile: what is on screen now goes next.
    shown.add("d");
    await end("b");
    expect(started).toEqual(["b", "d"]);
    await end("d");
    await end("a");
    expect(started).toEqual(["b", "d", "a", "c"]);
  });

  it("lets a panel off screen have its turn after a while", async () => {
    let now = 0;
    const { started, add, end } = played(1, () => now);
    void add("first");
    await settled();
    void add("below", { onScreen: () => false });
    void add("seen", { onScreen: () => true });
    now = OFF_SCREEN_WAIT_MS;
    void add("seen later", { onScreen: () => true });
    await end("first");
    expect(started).toEqual(["first", "below"]);
  });

  it("does not start what was cancelled while it waited, and goes on after a failure", async () => {
    const limiter = createLimiter(1);
    const cancel = new AbortController();
    const failing = limiter.run(() => Promise.reject(new Error("source down")));
    const dropped = limiter.run(() => Promise.resolve("dropped"), { signal: cancel.signal });
    const last = limiter.run(() => Promise.resolve("last"));
    cancel.abort(new Error("left"));
    await expect(dropped).rejects.toThrow("left");
    await expect(failing).rejects.toThrow("source down");
    await expect(last).resolves.toBe("last");
    expect(limiter.stats()).toEqual({ active: 0, waiting: 0 });
  });
});

describe("panel queries at once", () => {
  afterEach(() => {
    Reflect.deleteProperty(performance, "getEntriesByType");
  });

  function loadedOver(protocol: string) {
    Object.defineProperty(performance, "getEntriesByType", {
      configurable: true,
      value: vi.fn(() => [{ nextHopProtocol: protocol }]),
    });
  }

  it("leaves one of the browser's six connections to everything else over HTTP/1.1", () => {
    expect(PANEL_QUERY_CONCURRENCY).toBe(5);
    loadedOver("http/1.1");
    expect(panelQueryPlaces()).toBe(PANEL_QUERY_CONCURRENCY);
    // A browser that does not say it.
    loadedOver("");
    expect(panelQueryPlaces()).toBe(PANEL_QUERY_CONCURRENCY);
  });

  it("runs as many as the server allows a person where requests share a connection", () => {
    for (const protocol of ["h2", "h3"]) {
      loadedOver(protocol);
      expect(panelQueryPlaces()).toBe(PANEL_QUERY_CONCURRENCY_SHARED);
    }
  });
});
