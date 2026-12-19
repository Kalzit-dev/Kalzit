import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY, usePhone } from "./usePhone";

function fakeMedia(initial: boolean) {
  const listeners = new Set<() => void>();
  const media = {
    matches: initial,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  const matchMedia = vi.fn((query: string) => {
    expect(query).toBe(PHONE_QUERY);
    return media;
  });
  vi.stubGlobal("matchMedia", matchMedia);
  return {
    set(matches: boolean) {
      media.matches = matches;
      for (const listener of listeners) listener();
    },
  };
}

describe("usePhone", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks the one phone breakpoint of the kit", () => {
    expect(PHONE_QUERY).toBe("(max-width: 48rem)");
  });

  it("follows the window across the breakpoint", () => {
    const media = fakeMedia(false);
    const { result } = renderHook(() => usePhone());
    expect(result.current).toBe(false);
    act(() => media.set(true));
    expect(result.current).toBe(true);
    act(() => media.set(false));
    expect(result.current).toBe(false);
  });

  it("is false where the browser cannot tell", () => {
    vi.stubGlobal("matchMedia", undefined);
    const { result } = renderHook(() => usePhone());
    expect(result.current).toBe(false);
  });
});
