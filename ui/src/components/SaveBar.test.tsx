import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n/i18n";
import { SaveBar } from "./SaveBar";

describe("SaveBar", () => {
  it("is not there while nothing is changed", () => {
    const { container } = render(<SaveBar changes={[]} onSave={() => undefined} />);
    expect(container.innerHTML).toBe("");
  });

  it("says what is changed and offers Discard and Save", async () => {
    setLanguage("de");
    const save = vi.fn();
    const discard = vi.fn();
    render(<SaveBar changes={["Zeitraum", "Empfänger"]} onSave={save} onDiscard={discard} />);
    const bar = screen.getByRole("region", { name: "Speichern" });
    expect(bar.textContent).toContain("2 Änderungen nicht gespeichert: Zeitraum, Empfänger.");
    await userEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(discard).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("names one change in the singular, in English too", () => {
    setLanguage("en");
    render(<SaveBar changes={["Threshold"]} onSave={() => undefined} />);
    expect(screen.getByRole("region", { name: "Save" }).textContent).toContain(
      "1 unsaved change: Threshold.",
    );
    // Without a saved state to go back to there is no Discard.
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
  });

  it("stands from the start for a new item, with its own word for Save", () => {
    setLanguage("de");
    render(<SaveBar changes={[]} always saveLabel="Bericht anlegen" onSave={() => undefined} />);
    expect(screen.getByRole("button", { name: "Bericht anlegen" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Verwerfen" })).toBeNull();
  });

  it("holds a second save while saving, and marks a phone-only action", () => {
    setLanguage("de");
    const save = vi.fn();
    render(
      <SaveBar
        changes={["Grenze"]}
        onSave={save}
        onDiscard={() => undefined}
        saving
        extra={<button type="button">Jetzt auswerten</button>}
        extraOnPhone
      />,
    );
    expect(screen.getByRole("button", { name: "Speichern" }).getAttribute("aria-busy")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: "Verwerfen" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Jetzt auswerten" }).parentElement?.className).toBe(
      "save-bar__extra save-bar__extra--phone",
    );
  });
});
