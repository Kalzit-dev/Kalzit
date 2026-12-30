import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FramedEditor, QueryEditorFrame } from "./EditorShell";

/** What the frame of a query editor shows where there is little room (board Explore091, 4M, 14). */

function phone(narrow: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: narrow && query === "(width < 48rem)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const open = vi.fn();

function frame(head?: string) {
  return render(
    <QueryEditorFrame headEnd="Explain and Draft" headEndShort="One icon" footStart="Last hour">
      <FramedEditor
        head={head}
        foot={<button type="button">Open as pattern</button>}
        footEntries={[{ key: "open", label: "Open as pattern", onSelect: open }]}
      />
    </QueryEditorFrame>,
  );
}

describe("the frame of a query editor", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says everything in words on a wide window", () => {
    phone(false);
    frame("Pattern | Cypher");
    expect(screen.getByText("Explain and Draft")).toBeTruthy();
    expect(screen.queryByText("One icon")).toBeNull();
    expect(screen.getByRole("button", { name: "Open as pattern" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More for this query" })).toBeNull();
  });

  it("puts what the source offers into a menu on a phone", async () => {
    const user = userEvent.setup();
    phone(true);
    frame("Pattern | Cypher");
    expect(screen.getByText("One icon")).toBeTruthy();
    expect(screen.queryByText("Explain and Draft")).toBeNull();
    expect(screen.getByText("Last hour", { exact: false })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "More for this query" }));
    await user.click(screen.getByRole("menuitem", { name: "Open as pattern" }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("keeps the words in the head where no switch stands beside them", () => {
    phone(true);
    frame();
    expect(screen.getByText("Explain and Draft")).toBeTruthy();
  });
});
