import { afterEach, describe, expect, it, vi } from "vitest";

// The real one: the tests' setup lets everything else go on at once, as nothing is drawn there.
const { painted } = await vi.importActual<typeof import("./painted")>("./painted");

afterEach(() => vi.useRealTimers());

describe("painted", () => {
  it("goes on in the task after the next frame, not in the frame itself", async () => {
    vi.useFakeTimers();
    const seen: string[] = [];
    requestAnimationFrame(() => seen.push("frame"));
    void painted().then(() => seen.push("on"));
    await Promise.resolve();
    expect(seen).toEqual([]);
    vi.advanceTimersToNextFrame();
    await Promise.resolve();
    expect(seen).toEqual(["frame"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toEqual(["frame", "on"]);
  });

  it("does not wait for a frame in a hidden tab, which draws none", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", () => 0);
    let on = false;
    void painted().then(() => {
      on = true;
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(on).toBe(true);
    vi.unstubAllGlobals();
  });
});
