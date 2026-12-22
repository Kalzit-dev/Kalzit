import { describe, expect, it } from "vitest";
import {
  causeOf,
  guardGaps,
  judgeMenu,
  LOOKS,
  looksFor,
  retryLines,
  WEBKIT_LOOKS,
} from "./sweep-seen";

describe("a page that did not open", () => {
  it("is the server's fault when nobody gets an answer, whatever the browser did", () => {
    expect(causeOf(false, false)).toBe("server");
    expect(causeOf(true, false)).toBe("server");
  });

  it("is the browser's fault only when it never began", () => {
    expect(causeOf(false, true)).toBe("browser");
    expect(causeOf(false, undefined)).toBe("browser");
    expect(causeOf(true, true)).toBe("page");
    expect(causeOf(true, undefined)).toBe("page");
  });

  it("gets more looks only where WebKit lost it", () => {
    expect(looksFor("webkit", "browser")).toBe(WEBKIT_LOOKS);
    expect(looksFor("webkit", "server")).toBe(LOOKS);
    expect(looksFor("webkit", "page")).toBe(LOOKS);
    expect(looksFor("chromium", "browser")).toBe(LOOKS);
    expect(looksFor("firefox", "browser")).toBe(LOOKS);
  });

  it("is named with its cause, a sign-in by its own name", () => {
    const lines = retryLines("dashboards", "light-en-360", [
      { kind: "the page hung while its address was loading", cause: "server" },
      { what: "sign-in", kind: "the page hung while signing in", cause: "browser" },
    ]);
    expect(lines).toEqual([
      {
        text: "dashboards: the server gave no answer, to another client neither: the page hung while its address was loading",
        at: "light-en-360",
      },
      {
        text: "sign-in: the browser never began with it, the server answered others: the page hung while signing in",
        at: "light-en-360",
      },
    ]);
  });
});

describe("a menu out of reach", () => {
  it("is judged on the page opened anew, never beside what an earlier menu left", () => {
    expect(judgeMenu("covered", false, false)).toEqual({ kind: "again" });
    expect(judgeMenu("covered", false, true)).toEqual({ kind: "again" });
    expect(judgeMenu("off", false, false)).toEqual({ kind: "again" });
  });

  it("was not looked at when a dialog stands over a page that is none", () => {
    expect(judgeMenu("covered", true, false)).toMatchObject({ kind: "missed", blocked: false });
  });

  it("is not applicable behind the page's own dialog and when it is switched off", () => {
    expect(judgeMenu("covered", true, true)).toMatchObject({ kind: "missed", blocked: true });
    expect(judgeMenu("off", true, false)).toMatchObject({ kind: "missed", blocked: true });
  });

  it("is pressed when nothing is in the way", () => {
    expect(judgeMenu("", false, false)).toEqual({ kind: "press" });
  });
});

describe("a guard's results", () => {
  const list = { names: ["home", "members"], runs: [360, 1280] };

  it("name a page that has a result of one run only", () => {
    const results = [
      { page: "home", widths: [360, 390] },
      { page: "home", widths: [768, 1280] },
      { page: "members", widths: [360, 390] },
    ];
    expect(guardGaps("layout-rules-en", list, results)).toEqual([
      { text: "members: no result came", at: "layout-rules-en, 1280 px" },
    ]);
  });

  it("name a page without any result where the guard makes one run", () => {
    const results = [{ page: "home", widths: [1280, 1500] }];
    expect(guardGaps("focus-rings-en", { ...list, runs: [] }, results)).toEqual([
      { text: "members: no result came", at: "focus-rings-en" },
    ]);
  });

  it("say so when nothing of the guard came", () => {
    expect(guardGaps("frames-en", list, [])).toEqual([
      { text: "no page of this guard", at: "frames-en" },
    ]);
  });
});
