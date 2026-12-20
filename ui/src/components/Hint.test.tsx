import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Hint } from "./Hint";

describe("Hint", () => {
  it("is a hint line, kept on every device unless it only explains keys", () => {
    render(<Hint>Ein Satz zur Arbeit.</Hint>);
    expect(screen.getByText("Ein Satz zur Arbeit.").className).toBe("hint");
  });

  it("carries keyboard-only when it only explains keys (phone audit D10)", () => {
    render(
      <Hint keyboardOnly className="target__shortcut">
        Strg+Eingabe führt aus.
      </Hint>,
    );
    const hint = screen.getByText("Strg+Eingabe führt aus.");
    expect(hint.classList.contains("keyboard-only")).toBe(true);
    expect(hint.classList.contains("hint")).toBe(true);
    expect(hint.classList.contains("target__shortcut")).toBe(true);
  });
});
