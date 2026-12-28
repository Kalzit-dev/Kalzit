import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GuideBlocks } from "./GuideBlocks";

describe("a guide page on the help route", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lets the keyboard reach a command or a table wider than its place, by name (S-12)", () => {
    const checks: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(check: () => void) {
          checks.push(check);
        }
        observe() {}
        disconnect() {}
      },
    );
    render(
      <GuideBlocks
        source={"```sh\nsudo kalzit setup-code\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |"}
      />,
    );
    const code = screen.getByText("sudo kalzit setup-code").parentElement as HTMLElement;
    const table = screen.getByRole("table", { name: "Table: A, B" });
    expect(code.hasAttribute("tabindex")).toBe(false);
    for (const box of [code, table]) {
      Object.defineProperty(box, "scrollWidth", { configurable: true, value: 600 });
      Object.defineProperty(box, "clientWidth", { configurable: true, value: 200 });
    }
    act(() => {
      for (const check of checks) check();
    });
    expect(screen.getByRole("group", { name: "Code" })).toBe(code);
    expect(code.tabIndex).toBe(0);
    expect(table.tabIndex).toBe(0);
    expect(screen.getByRole("table", { name: "Table: A, B" })).toBe(table);
  });

  it("keeps an item's indented lines, nested list and later paragraph in the item (UIP-34)", () => {
    const source = [
      "1. **Setup code**: where it is:",
      "   - **File**: `setup-token.txt` in the data folder, by default",
      "     `C:\\ProgramData\\Kalzit\\data\\setup-token.txt` on Windows.",
      "     - Windows: enter",
      '       `Get-Content "setup-token.txt"`.',
      "     - Linux: `sudo kalzit setup-code`.",
      "",
      "     `kalzit setup-code` finds a data folder of your own.",
      "2. **Your account**",
    ].join("\n");
    const { container } = render(<GuideBlocks source={source} />);
    const steps = container.querySelectorAll(":scope > ol > li");
    expect(steps).toHaveLength(2);
    const file = container.querySelector("ol > li > ul > li") as HTMLElement;
    expect(file.textContent).toContain("C:\\ProgramData\\Kalzit\\data\\setup-token.txt");
    expect(file.querySelectorAll(":scope > ul > li")).toHaveLength(2);
    expect(file.querySelector(":scope > ul > li code")?.textContent).toBe(
      'Get-Content "setup-token.txt"',
    );
    expect(file.querySelector(":scope > p:last-child")?.textContent).toBe(
      "kalzit setup-code finds a data folder of your own.",
    );
  });

  it("keeps safe links, drops unsafe ones and pictures, and anchors its headings", () => {
    const { container } = render(
      <GuideBlocks
        source={[
          "# Getting started",
          "",
          "See [Installation](/help/installation#docker) and [bad](javascript:alert(1)).",
          "",
          "![A picture](x.png)",
        ].join("\n")}
      />,
    );
    expect(container.querySelector("h1")?.id).toBe("getting-started");
    const links = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/help/installation#docker"]);
    expect(container.textContent).toContain("bad");
    expect(container.querySelector("img")).toBeNull();
  });
});
