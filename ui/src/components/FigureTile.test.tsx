import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FigureTile, FigureTiles } from "./FigureTile";

describe("FigureTile", () => {
  it("is plain text, or as a whole a toggle button that filters", async () => {
    const onPress = vi.fn();
    render(
      <FigureTiles label="Quellen">
        <FigureTile label="Alle" value={5} />
        <FigureTile label="Fehler" value={2} note="seit gestern" onPress={onPress} pressed />
      </FigureTiles>,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Fehler 2 seit gestern" })).toBe(buttons[0]);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(buttons[0] as HTMLElement);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("stands in even lines, so that no tile is left alone", () => {
    const classesOf = (count: number) => {
      const { container, unmount } = render(
        <FigureTiles>
          {Array.from({ length: count }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the tiles never change places
            <FigureTile key={index} label={`Wert ${index}`} value={index} />
          ))}
        </FigureTiles>,
      );
      const name = container.querySelector("ul")?.className;
      unmount();
      return name;
    };
    expect(classesOf(1)).toBe("figure-tiles");
    expect(classesOf(2)).toBe("figure-tiles figure-tiles--2 figure-tiles--pairs");
    // Three stand as three or one under the other, never as two and one.
    expect(classesOf(3)).toBe("figure-tiles figure-tiles--3");
    expect(classesOf(4)).toBe("figure-tiles figure-tiles--4 figure-tiles--pairs");
    expect(classesOf(5)).toBe("figure-tiles figure-tiles--3");
    expect(classesOf(6)).toBe("figure-tiles figure-tiles--3 figure-tiles--pairs");
    expect(classesOf(7)).toBe("figure-tiles figure-tiles--4");
    expect(classesOf(8)).toBe("figure-tiles figure-tiles--4 figure-tiles--pairs");
  });

  it("stands as one line of counts on request", () => {
    render(
      <FigureTiles line label="Status">
        <FigureTile label="Verbunden" value={4} onPress={() => undefined} pressed={false} />
        <FigureTile label="Langsam" value={1} onPress={() => undefined} pressed={false} />
      </FigureTiles>,
    );
    expect(screen.getByRole("list", { name: "Status" }).className).toContain("figure-tiles--line");
    expect(screen.getByRole("button", { name: "Langsam 1" })).toBeTruthy();
  });

  it("counts only the tiles that are there and draws nothing without one", () => {
    const { container, rerender } = render(
      <FigureTiles>
        <FigureTile label="Alle" value={5} />
        {null}
        <FigureTile label="Fehler" value={2} />
      </FigureTiles>,
    );
    expect(container.querySelector("ul")?.classList.contains("figure-tiles--2")).toBe(true);
    rerender(<FigureTiles>{[]}</FigureTiles>);
    expect(container.innerHTML).toBe("");
  });
});
