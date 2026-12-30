import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SearchBox } from "./SearchBox";
import { SEARCH_LIST, type SearchHit } from "./search";

const hit = (index: number): SearchHit => ({
  kind: "node",
  index,
  caption: `Server ${index + 1}`,
  label: "Host",
  property: null,
  text: `Server ${index + 1}`,
  start: 0,
  end: 6,
});

function Search({ count, onJump }: { count: number; onJump: (index: number) => void }) {
  const [query, setQuery] = useState("server");
  const [current, setCurrent] = useState(-1);
  return (
    <SearchBox
      query={query}
      onQuery={setQuery}
      scope={{ captions: true, properties: true, edges: false }}
      onScope={() => undefined}
      hits={Array.from({ length: count }, (_, index) => hit(index))}
      current={current}
      onJump={(index) => {
        onJump(index);
        setCurrent(index);
      }}
      onClose={() => undefined}
      noteOf={() => null}
      nodes={count}
    />
  );
}

const field = () => screen.getByRole("combobox", { name: "Search on the canvas" });
const marked = () =>
  document.getElementById(field().getAttribute("aria-activedescendant") ?? "")?.textContent;

describe("the search on the canvas", () => {
  it("only marks with the arrow keys and jumps with Enter or a click", async () => {
    const user = userEvent.setup();
    const onJump = vi.fn();
    render(<Search count={4} onJump={onJump} />);
    expect(marked()).toContain("Server 1");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(marked()).toContain("Server 3");
    expect(onJump).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onJump).toHaveBeenLastCalledWith(2);
    expect(marked()).toContain("Server 3");
    await user.click(screen.getByRole("option", { name: /Server 2/ }));
    expect(onJump).toHaveBeenLastCalledWith(1);
    expect(onJump).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(field());
  });

  it("goes through the hits with Enter, and back with Shift+Enter", async () => {
    const user = userEvent.setup();
    const onJump = vi.fn();
    render(<Search count={3} onJump={onJump} />);
    await user.keyboard("{Enter}{Enter}{Enter}{Enter}");
    expect(onJump.mock.calls).toEqual([[0], [1], [2], [0]]);
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(onJump).toHaveBeenLastCalledWith(2);
  });

  it("goes on with Enter past the end of the list, where nothing is marked", () => {
    const onJump = vi.fn();
    render(<Search count={SEARCH_LIST + 2} onJump={onJump} />);
    for (let i = 0; i < SEARCH_LIST + 2; i += 1) {
      fireEvent.keyDown(field(), { key: "Enter" });
    }
    expect(onJump).toHaveBeenLastCalledWith(SEARCH_LIST + 1);
    expect(field().hasAttribute("aria-activedescendant")).toBe(false);
  });
});
