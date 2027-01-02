import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n/i18n";
import { ActionBar, SaveBar } from "./SaveBar";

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

  it("stands without anything to save yet, its Save off", () => {
    setLanguage("en");
    render(<SaveBar changes={[]} always saved saveDisabled onSave={() => undefined} />);
    expect(screen.getByRole("region", { name: "Save" }).textContent).toContain(
      "No unsaved changes.",
    );
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
  });

  it("stands from the start for a new item, with its own word for Save", () => {
    setLanguage("de");
    render(<SaveBar changes={[]} always saveLabel="Bericht anlegen" onSave={() => undefined} />);
    expect(screen.getByRole("button", { name: "Bericht anlegen" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Verwerfen" })).toBeNull();
    // It says that the item is not kept yet, so on a phone the button does not stand alone.
    expect(screen.getByRole("region", { name: "Speichern" }).textContent).toContain(
      "Neu, noch nicht gespeichert.",
    );
  });

  it("calls a saved item standing for its extra action unchanged, not new", () => {
    setLanguage("de");
    render(
      <SaveBar
        changes={[]}
        always
        saved
        extra={<button type="button">Jetzt auswerten</button>}
        onSave={() => undefined}
      />,
    );
    const text = screen.getByRole("region", { name: "Speichern" }).textContent;
    expect(text).toContain("Keine ungespeicherten Änderungen.");
    expect(text).not.toContain("Neu");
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

describe("SaveBar and the notifications", () => {
  const room = () => document.documentElement.style.getPropertyValue("--save-bar-room");
  const at = (top: number) =>
    vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, top, 800, 48));

  afterEach(() => vi.restoreAllMocks());

  it("tells the notifications the room it takes at the window's edge, while it stands", () => {
    at(window.innerHeight - 64);
    const bar = (changes: string[]) => <SaveBar changes={changes} onSave={() => undefined} />;
    const { rerender, unmount } = render(bar([]));
    expect(room()).toBe("");
    rerender(bar(["Threshold"]));
    expect(room()).toBe("64px");
    // The page's end is reached: the bar stands higher than the window's edge.
    at(window.innerHeight - 90);
    fireEvent.scroll(window);
    expect(room()).toBe("90px");
    rerender(bar([]));
    expect(room()).toBe("");
    rerender(bar(["Threshold"]));
    unmount();
    expect(room()).toBe("");
  });

  it("takes no room far above the edge or in the flow", () => {
    at(100);
    const { unmount } = render(<SaveBar changes={["Threshold"]} onSave={() => undefined} />);
    expect(room()).toBe("");
    unmount();
    at(window.innerHeight - 64);
    render(<SaveBar placement="inline" changes={["Threshold"]} onSave={() => undefined} />);
    expect(room()).toBe("");
  });
});

describe("ActionBar", () => {
  it("is a named region at the lower edge with the page's actions and nothing else", () => {
    render(
      <ActionBar label="Aktionen">
        <button type="button">Stummschalten</button>
        <button type="button">Bearbeiten</button>
      </ActionBar>,
    );
    const bar = screen.getByRole("region", { name: "Aktionen" });
    expect(bar.className).toBe("save-bar save-bar--actions");
    expect(bar.textContent).toBe("StummschaltenBearbeiten");
    expect(bar.querySelector(".save-bar__text")).toBeNull();
  });

  it("keeps a room at the page's end that a phone's fixed bar would otherwise cover", () => {
    const { container } = render(
      <ActionBar label="Aktionen">
        <button type="button">Bearbeiten</button>
      </ActionBar>,
    );
    const room = container.querySelector(".save-bar__room");
    expect(room).not.toBeNull();
    expect(room?.getAttribute("aria-hidden")).toBe("true");
    expect(room?.textContent).toBe("");
    // Right before the bar, so the room is where the page ends.
    expect(room?.nextElementSibling).toBe(screen.getByRole("region", { name: "Aktionen" }));
  });

  it("needs no room in the flow", () => {
    const { container } = render(
      <ActionBar label="Aktionen" placement="inline">
        <button type="button">Bearbeiten</button>
      </ActionBar>,
    );
    expect(container.querySelector(".save-bar__room")).toBeNull();
    expect(screen.getByRole("region", { name: "Aktionen" }).className).toBe(
      "save-bar save-bar--actions save-bar--inline",
    );
  });
});
