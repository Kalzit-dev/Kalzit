import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "../lib/toasts";
import { CodeBlock } from "./CodeBlock";

let report: () => void = () => undefined;

class FakeResizeObserver {
  constructor(callback: () => void) {
    report = callback;
  }
  observe() {}
  disconnect() {}
}

/** The toasts of the page, as text. */
function Toasts() {
  const { confirmation, error } = useToasts();
  return (
    <>
      <output>{confirmation?.message}</output>
      <output>{error?.message}</output>
    </>
  );
}

const TEN = Array.from({ length: 10 }, (_, line) => `line ${line + 1}`).join("\n");

describe("CodeBlock", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a figure named by its language and caption; the code is never translated", () => {
    const { container } = render(<CodeBlock code="SELECT 1" language="SQL" caption="Query" />);
    expect(screen.getByRole("figure", { name: "SQL · Query" })).toBeTruthy();
    expect(screen.getByText("SELECT 1").getAttribute("translate")).toBe("no");
    expect(container.querySelector(".code-block__code--wrap")).not.toBeNull();
    // No copying unless it is named.
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("copies the whole code and says so, or that it did not work", async () => {
    const user = userEvent.setup();
    render(
      <>
        <CodeBlock code={TEN} maxLines={2} copyLabel="Copy the query" />
        <Toasts />
      </>,
    );
    const copy = screen.getByRole("button", { name: "Copy the query" });
    await user.click(copy);
    expect(await navigator.clipboard.readText()).toBe(TEN);
    expect(await screen.findByText("Copied.")).toBeTruthy();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await user.click(copy);
    expect(await screen.findByText("Copying did not work. Select the text instead.")).toBeTruthy();
  });

  it("shows the first lines and the rest on request", async () => {
    const user = userEvent.setup();
    render(<CodeBlock code={TEN} caption="Query" maxLines={4} moreLabel="Show the whole query" />);
    const code = screen.getByText(/line 1/);
    const more = screen.getByRole("button", { name: "Show the whole query" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(more.getAttribute("aria-controls")).toBe(code.id);
    expect(code.className).toContain("code-block__code--cut");
    expect(screen.getByRole("figure").style.getPropertyValue("--code-lines")).toBe("4");
    await user.click(more);
    const less = screen.getByRole("button", { name: "Show less" });
    expect(less).toBe(more);
    expect(less.getAttribute("aria-expanded")).toBe("true");
    expect(code.className).not.toContain("code-block__code--limited");
  });

  it("offers the rest too when few long lines wrap to many; nothing when all of it shows", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    render(<CodeBlock code="SELECT a, b, c" caption="Query" maxLines={2} />);
    expect(screen.queryByRole("button")).toBeNull();
    const code = screen.getByText("SELECT a, b, c");
    Object.defineProperty(code, "scrollHeight", { configurable: true, value: 90 });
    Object.defineProperty(code, "clientHeight", { configurable: true, value: 40 });
    act(() => report());
    expect(screen.getByRole("button", { name: "Show all" })).toBeTruthy();
    // Cut off, not a box to scroll with the keys.
    expect(code.hasAttribute("tabindex")).toBe(false);
  });

  it("scrolls sideways without offering a rest that is not there, and with one keeps the keys", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const wide = () => {
      const code = screen.getByText(/line 1/);
      Object.defineProperty(code, "scrollWidth", { configurable: true, value: 900 });
      Object.defineProperty(code, "clientWidth", { configurable: true, value: 300 });
      act(() => report());
      return code;
    };
    const { rerender } = render(
      <CodeBlock code="line 1" caption="Query" wrap={false} maxLines={2} />,
    );
    expect(wide().getAttribute("tabindex")).toBe("0");
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<CodeBlock code={TEN} caption="Query" wrap={false} maxLines={2} />);
    expect(screen.getByRole("button", { name: "Show all" })).toBeTruthy();
    expect(wide().getAttribute("tabindex")).toBe("0");
  });

  it("is a named tab stop while it scrolls", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    render(<CodeBlock code={TEN} caption="Query" wrap={false} maxLines={2} rest="scroll" />);
    const code = screen.getByText(/line 1/);
    Object.defineProperty(code, "scrollWidth", { configurable: true, value: 900 });
    Object.defineProperty(code, "clientWidth", { configurable: true, value: 300 });
    act(() => report());
    expect(screen.getByRole("group", { name: "Query" })).toBe(code);
    expect(code.getAttribute("tabindex")).toBe("0");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
