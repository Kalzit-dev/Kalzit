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
});
