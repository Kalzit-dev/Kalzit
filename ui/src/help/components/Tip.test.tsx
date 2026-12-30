import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { installFakeIntersection } from "../../test/fakeLive";
import type { TipState } from "../tips";
import { Tip, TipJump } from "./Tip";

const shown: TipState = {
  visible: true,
  seen: vi.fn(),
  dismiss: vi.fn(),
  turnOff: vi.fn(),
};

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

  it("counts as seen only once it is in view", () => {
    const view = installFakeIntersection();
    const seen = vi.fn();
    render(<Tip tip={{ ...shown, seen }}>Schritte formen das Ergebnis.</Tip>);
    view.show(screen.getByRole("note"), false);
    expect(seen).not.toHaveBeenCalled();
    view.show(screen.getByRole("note"), true);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("counts as seen where it is not drawn at all, so other tips get their turn", () => {
    installFakeIntersection();
    const seen = vi.fn();
    render(
      <>
        <style>{".keyboard-only { display: none; }"}</style>
        <Tip tip={{ ...shown, seen }} keyboardOnly>
          Strg+Eingabe
        </Tip>
      </>,
    );
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("is reached from before the work it stands below", async () => {
    render(
      <>
        <TipJump tip={shown} target="tip" />
        <Tip tip={shown} id="tip">
          Schritte formen das Ergebnis.
        </Tip>
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Go to the tip below the result" }));
    expect(document.activeElement).toBe(screen.getByRole("note"));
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
