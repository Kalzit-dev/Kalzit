import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPhone, PHONE_QUERY, usePhone, WIDE_QUERY } from "./breakpoints";

/** A window whose phone query matches while `phone` holds, and that can cross the breakpoint. */
function stubWindow(phone: boolean) {
  let matches = phone;
  const target = new EventTarget();
  const asked: string[] = [];
  vi.stubGlobal("matchMedia", (query: string) => {
    asked.push(query);
    return {
      get matches() {
        return query === PHONE_QUERY ? matches : !matches;
      },
      media: query,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    };
  });
  return {
    asked,
    cross(next: boolean) {
      matches = next;
      act(() => {
        target.dispatchEvent(new Event("change"));
      });
    },
  };
}

function Shows() {
  return <p>{usePhone() ? "phone" : "wide"}</p>;
}

describe("the phone breakpoint (phone audit D9)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("spells the breakpoint one way for both sides", () => {
    expect(PHONE_QUERY).toBe("(width < 48rem)");
    expect(WIDE_QUERY).toBe("(width >= 48rem)");
  });

  it("asks the window with the one phone query", () => {
    const window = stubWindow(true);
    expect(isPhone()).toBe(true);
    expect(window.asked).toEqual([PHONE_QUERY]);
    window.cross(false);
    expect(isPhone()).toBe(false);
  });

  it("is no phone where there is no matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(isPhone()).toBe(false);
  });

  it("follows the window as it crosses the breakpoint", () => {
    const window = stubWindow(false);
    render(<Shows />);
    expect(screen.getByText("wide")).toBeTruthy();
    window.cross(true);
    expect(screen.getByText("phone")).toBeTruthy();
    window.cross(false);
    expect(screen.getByText("wide")).toBeTruthy();
  });
});
