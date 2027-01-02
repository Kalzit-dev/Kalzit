import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AvatarRow, type RowPerson } from "./AvatarRow";
import { placed } from "./rowOfPeople";

const person = (key: string): RowPerson => ({ key, name: `Name ${key}`, detail: "watching" });

describe("placed", () => {
  const here = (key: string) => ({ item: { key }, phase: "here" as const });

  it("marks who came and keeps who left in their place", () => {
    const next = placed(
      [here("a"), here("b"), here("c")],
      [{ key: "d" }, { key: "a" }, { key: "c" }],
    );
    expect(next.map((one) => `${one.item.key}:${one.phase}`)).toEqual([
      "d:new",
      "b:gone",
      "a:here",
      "c:here",
    ]);
  });

  it("takes someone who comes back while fading as new", () => {
    const left = placed([here("a"), here("b")], [{ key: "a" }]);
    expect(left.map((one) => one.phase)).toEqual(["here", "gone"]);
    expect(placed(left, [{ key: "a" }, { key: "b" }]).map((one) => one.phase)).toEqual([
      "here",
      "new",
    ]);
  });
});

describe("AvatarRow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is a group of buttons that say who and what, and how many more there are", () => {
    const onOpen = vi.fn();
    render(
      <AvatarRow
        label="6 people"
        people={["a", "b", "c", "d"].map(person)}
        total={6}
        shown={3}
        open={false}
        onOpen={onOpen}
      />,
    );
    expect(screen.getByRole("group", { name: "6 people" })).toBeTruthy();
    const first = screen.getByRole("button", { name: "Name a, watching" });
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /Name d/ })).toBeNull();
    const more = screen.getByRole("button", { name: "+3, 6 people" });
    expect(more.textContent).toBe("+3");
    fireEvent.click(first);
    fireEvent.click(more);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("drops who left after they have faded, and they are no button meanwhile", () => {
    const row = (keys: string[]) => (
      <AvatarRow
        label="people"
        people={keys.map(person)}
        shown={5}
        open={false}
        onOpen={() => undefined}
      />
    );
    const { container, rerender } = render(row(["a", "b"]));
    expect(container.querySelector(".avatar-row__item--new")).toBeNull();
    rerender(row(["a", "c"]));
    expect(container.querySelectorAll(".avatar-row__item--new")).toHaveLength(1);
    expect(container.querySelectorAll(".avatar-row__item--gone")).toHaveLength(1);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(container.querySelectorAll(".avatar-row__item")).toHaveLength(2);
  });
});
