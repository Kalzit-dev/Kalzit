import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { stubPhone } from "../test/matchMedia";
import { Input, Textarea } from "./Field";
import { SegmentedControl } from "./SegmentedControl";
import { SettingCard, SettingRow, SettingRows } from "./SettingRow";
import { Switch } from "./Switch";

/** The texts a control is described by, in the order they are read. */
function descriptionOf(control: HTMLElement): string[] {
  return (control.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter((id) => id !== "")
    .map((id) => document.getElementById(id)?.textContent ?? `missing ${id}`);
}

/** A row whose reset works: the line with the button goes with it. */
function ResettableRow() {
  const [on, setOn] = useState(true);
  return (
    <SettingRow
      label="HSTS"
      state={on ? { kind: "changed", defaultText: "Off", onReset: () => setOn(false) } : undefined}
    >
      <Switch checked={on} onChange={() => undefined} />
    </SettingRow>
  );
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

  it("hands the focus to the control when the reset has done its work and goes", async () => {
    render(<ResettableRow />);
    await userEvent.click(screen.getByRole("button", { name: "Reset HSTS" }));
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("switch", { name: "HSTS" }));
  });

  it.each([
    [{ kind: "inherited", value: "30" }, "Like the server (30)"],
    [{ kind: "limited", max: "500" }, "up to 500 (server)"],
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
    const { rerender } = render(
      <SettingRow label="Name" state={null}>
        <Input defaultValue="Shop" />
      </SettingRow>,
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    expect(screen.getByRole("textbox").hasAttribute("aria-describedby")).toBe(false);
    rerender(row("saving"));
    expect(status.textContent).toBe("Saving…");
    expect(descriptionOf(screen.getByRole("textbox"))).toEqual(["Saving…"]);
    rerender(row("saved"));
    // The same live region: a new one would not be read out.
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("Saved");
  });

  it("marks a refused value, reads the reason first and names the value in effect", async () => {
    const onDiscard = vi.fn();
    render(
      <SettingRow
        label="Port"
        help="The port it listens on."
        error="Too high."
        inEffect="3000"
        onDiscard={onDiscard}
      >
        <Input defaultValue="99999" />
      </SettingRow>,
    );
    const input = screen.getByRole("textbox", { name: "Port" });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(descriptionOf(input)).toEqual([
      "Too high.",
      "In effect: 3000",
      "The port it listens on.",
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Discard Port" }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toBe("Too high.");
  });

  it.each(["beside", "stacked"] as const)("puts the reason after the control (%s)", (layout) => {
    render(
      <SettingRow label="Port" error="Too high." layout={layout} width="number">
        <Input defaultValue="99999" />
      </SettingRow>,
    );
    const follows = screen
      .getByRole("textbox", { name: "Port" })
      .compareDocumentPosition(screen.getByText("Too high."));
    expect(follows & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

  it("says that the server has it off and leads there", () => {
    render(
      <SettingRow
        label="Public links"
        state={{ kind: "serverOff", link: <a href="/admin/server/sharing">Open sharing</a> }}
      >
        <Switch checked={false} disabled onChange={() => undefined} />
      </SettingRow>,
    );
    expect(descriptionOf(screen.getByRole("switch"))).toEqual(["turned off on the server"]);
    expect(screen.getByRole("link", { name: "Open sharing" })).toBeTruthy();
  });

  it.each([false, true])(
    "names and describes a segmented control, refused too (its select on a phone: %s)",
    (phone) => {
      if (phone) {
        stubPhone();
        // A row of parts that is wider than its cell becomes the select.
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
          width: 400,
        } as DOMRect);
      }
      render(
        <SettingRow
          label="Density"
          help="For everyone."
          state={{ kind: "inherited", value: "Compact" }}
          error="Not allowed."
        >
          <SegmentedControl
            value="compact"
            options={[
              { value: "compact", label: "Compact" },
              { value: "wide", label: "Wide" },
            ]}
            onChange={() => undefined}
            aria-describedby="own"
          />
        </SettingRow>,
      );
      const control = phone
        ? screen.getByRole("combobox", { name: "Density" })
        : screen.getByRole("radiogroup", { name: "Density" });
      expect(descriptionOf(control)).toEqual([
        "Not allowed.",
        "For everyone.",
        "Like the server (Compact)",
        "missing own",
      ]);
      expect(control.getAttribute("aria-invalid")).toBe("true");
      vi.restoreAllMocks();
    },
  );

  it("joins a switch's own description with the row's", () => {
    render(
      <SettingRow label="HSTS" help="For browsers.">
        <Switch checked onChange={() => undefined} aria-describedby="own" />
      </SettingRow>,
    );
    expect(descriptionOf(screen.getByRole("switch"))).toEqual(["For browsers.", "missing own"]);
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
