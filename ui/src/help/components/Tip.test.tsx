import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TipState } from "../tips";
import { Tip } from "./Tip";

const shown: TipState = { visible: true, dismiss: vi.fn(), turnOff: vi.fn() };

describe("Tip", () => {
  it("is a note on every device by default", () => {
    render(<Tip tip={shown}>Schritte formen das Ergebnis.</Tip>);
    const note = screen.getByRole("note");
    expect(note.className).toBe("help-tip");
  });

  it("is keyboard-only when it is about keys (phone audit D10)", () => {
    render(
      <Tip tip={shown} keyboardOnly>
        Strg+Eingabe führt die Abfrage aus.
      </Tip>,
    );
    expect(screen.getByRole("note").classList.contains("keyboard-only")).toBe(true);
  });

  it("shows nothing while the tip is not to be shown", () => {
    render(
      <Tip tip={{ ...shown, visible: false }} keyboardOnly>
        Strg+Eingabe
      </Tip>,
    );
    expect(screen.queryByRole("note")).toBeNull();
  });
});
