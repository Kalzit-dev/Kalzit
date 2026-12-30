import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Input, Textarea } from "./Field";
import { SettingCard, SettingRow, SettingRows } from "./SettingRow";
import { Switch } from "./Switch";

/** The texts a control is described by, in the order they are read. */
function descriptionOf(control: HTMLElement): string[] {
  return (control.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter((id) => id !== "")
    .map((id) => document.getElementById(id)?.textContent ?? `missing ${id}`);
}

describe("SettingRow", () => {
  it("names a switch by its label, describes it by the help and toggles from both", async () => {
    const onChange = vi.fn();
    render(
      <SettingRow label="Public links" help="People without an account can open them.">
        <Switch checked={false} onChange={onChange} />
      </SettingRow>,
    );
    const toggle = screen.getByRole("switch", { name: "Public links" });
    expect(descriptionOf(toggle)).toEqual(["People without an account can open them."]);
    await userEvent.click(screen.getByText("Public links"));
    toggle.focus();
    await userEvent.keyboard(" ");
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { level: 3, name: "Public links" })).toBeTruthy();
  });

  it("says a changed value's default and names its reset", async () => {
    const onReset = vi.fn();
    render(
      <SettingRow label="HSTS" state={{ kind: "changed", defaultText: "Off", onReset }}>
        <Switch checked onChange={() => undefined} />
      </SettingRow>,
    );
    expect(descriptionOf(screen.getByRole("switch"))).toEqual(["Changed · default: Off"]);
    await userEvent.click(screen.getByRole("button", { name: "Reset HSTS" }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ kind: "inherited", value: "30" }, "Like the server: 30"],
    [
      { kind: "overridden", source: "KALZIT_SERVER_PORT" },
      "Set by KALZIT_SERVER_PORT. Change it there.",
    ],
    [
      { kind: "restart", active: "3000" },
      "Changed · applies after the next restart · in effect: 3000",
    ],
  ] as const)("describes the control by its state %o", (state, text) => {
    render(
      <SettingRow label="Port" state={state}>
        <Input defaultValue="8080" />
      </SettingRow>,
    );
    expect(descriptionOf(screen.getByRole("textbox", { name: "Port" }))).toEqual([text]);
  });

  it("announces that a value is being saved and is saved", () => {
    const row = (kind: "saving" | "saved") => (
      <SettingRow label="Name" state={{ kind }}>
        <Input defaultValue="Shop" />
      </SettingRow>
    );
    const { rerender } = render(row("saving"));
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Saving…");
    rerender(row("saved"));
    // The same live region: a new one would not be read out.
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("Saved");
  });

  it("marks a refused value, reads the reason first and names the value in effect", () => {
    render(
      <SettingRow label="Port" help="The port it listens on." error="Too high." inEffect="3000">
        <Input defaultValue="99999" />
      </SettingRow>,
    );
    const input = screen.getByRole("textbox", { name: "Port" });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(descriptionOf(input)).toEqual(["Too high.In effect: 3000", "The port it listens on."]);
    expect(screen.getByRole("alert").textContent).toBe("Too high.");
  });

  it("stays quiet about an error that comes while typing", () => {
    render(
      <SettingRow label="Port" error="No number." announceError={false}>
        <Input defaultValue="x" />
      </SettingRow>,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("No number.")).toBeTruthy();
  });

  it("hands its name to a control that reads no field", () => {
    render(
      <SettingRow label="Theme" help="For everyone.">
        {(control) => <fieldset {...control} />}
      </SettingRow>,
    );
    const group = screen.getByRole("group", { name: "Theme" });
    expect(descriptionOf(group)).toEqual(["For everyone."]);
    expect(document.querySelector("label")).toBeNull();
  });

  it("can take the focus from a link only when it has an id", () => {
    render(
      <SettingRows>
        <SettingRow id="port" label="Port" found>
          <Input />
        </SettingRow>
        <SettingRow label="Notes" layout="stacked" width="field">
          <Textarea />
        </SettingRow>
      </SettingRows>,
    );
    const row = document.getElementById("port");
    row?.focus();
    expect(document.activeElement).toBe(row);
    expect(row?.className).toBe("setting-row setting-row--found");
    const notes = screen.getByRole("textbox", { name: "Notes" }).closest(".setting-row");
    expect(notes?.hasAttribute("tabindex")).toBe(false);
  });
});

describe("SettingCard", () => {
  it("is a section named by its title, over the rows' headings", () => {
    render(
      <SettingCard title="Quotas" lead="You can lower each." footnote="In the audit log.">
        <SettingRow label="Members">
          <Input />
        </SettingRow>
      </SettingCard>,
    );
    const card = screen.getByRole("region", { name: "Quotas" });
    expect(card.textContent).toBe("QuotasYou can lower each.MembersIn the audit log.");
    expect(screen.getByRole("heading", { level: 2, name: "Quotas" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Members" })).toBeTruthy();
  });
});
