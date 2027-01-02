import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "../features/dashboards/ui/Dialog";
import { PHONE_QUERY } from "../styles/breakpoints";
import { optionLabels, pickOption } from "../test/select";
import { Field } from "./Field";
import { isInsideSelectPopup, Select } from "./Select";

const FRUITS = ["Apple", "Banana", "Blueberry", "Cherry", "Date"];

function Fruit({
  initial = "Banana",
  count = FRUITS.length,
}: {
  initial?: string;
  count?: number;
}) {
  const [value, setValue] = useState(initial);
  const names = Array.from({ length: count }, (_, i) => FRUITS[i] ?? `Fruit ${i}`);
  return (
    <form aria-label="Order">
      <label htmlFor="fruit">Fruit</label>
      <Select id="fruit" name="fruit" value={value} onChange={setValue} aria-describedby="hint">
        {names.map((name) => (
          <option key={name} value={name.toLowerCase()} disabled={name === "Cherry"}>
            {name}
          </option>
        ))}
      </Select>
      <p id="hint">Pick one</p>
      <output>{value}</output>
    </form>
  );
}

function Grouped({ onClose }: { onClose: () => void }) {
  const [value, setValue] = useState("a");
  return (
    <Dialog title="Pick" onClose={onClose}>
      <Select aria-label="Letter" value={value} onChange={setValue}>
        <optgroup label="First">
          <option value="a">A</option>
        </optgroup>
        <optgroup label="Second">
          <option value="b">B</option>
        </optgroup>
      </Select>
    </Dialog>
  );
}

describe("Select", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a labelled combobox that keeps its description and value", () => {
    render(<Fruit initial="banana" />);
    const control = screen.getByRole("combobox", { name: "Fruit" });
    expect(control.getAttribute("aria-expanded")).toBe("false");
    expect(control.getAttribute("aria-describedby")).toBe("hint");
    expect((control as HTMLButtonElement).value).toBe("banana");
    expect(control.textContent).toContain("Banana");
    const form = screen.getByRole("form", { name: "Order" }) as HTMLFormElement;
    expect(new FormData(form).get("fruit")).toBe("banana");
  });

  it("opens with the keys, moves, skips disabled options and chooses with Enter", async () => {
    const user = userEvent.setup();
    render(<Fruit initial="banana" />);
    const control = screen.getByRole("combobox", { name: "Fruit" });
    control.focus();
    await user.keyboard("{ArrowDown}");
    expect(control.getAttribute("aria-expanded")).toBe("true");
    const list = screen.getByRole("listbox", { name: "Fruit" });
    const active = () =>
      document.getElementById(control.getAttribute("aria-activedescendant") ?? "");
    expect(active()?.textContent).toBe("Banana");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    // Cherry is disabled: skipped.
    expect(active()?.textContent).toBe("Date");
    await user.keyboard("{Home}");
    expect(active()?.textContent).toBe("Apple");
    await user.keyboard("{End}{Enter}");
    expect(control.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(control);
    expect(list.isConnected).toBe(false);
    expect((control as HTMLButtonElement).value).toBe("date");
  });

  it("jumps to typed letters and closes on Escape without a change", async () => {
    const user = userEvent.setup();
    render(<Fruit initial="apple" />);
    const control = screen.getByRole("combobox", { name: "Fruit" });
    control.focus();
    await user.keyboard("b");
    const active = () =>
      document.getElementById(control.getAttribute("aria-activedescendant") ?? "");
    expect(active()?.textContent).toBe("Banana");
    await user.keyboard("l");
    expect(active()?.textContent).toBe("Blueberry");
    await user.keyboard("{Escape}");
    expect(control.getAttribute("aria-expanded")).toBe("false");
    expect((control as HTMLButtonElement).value).toBe("apple");
  });

  it("chooses with the pointer and marks the chosen option", async () => {
    const user = userEvent.setup();
    render(<Fruit initial="apple" />);
    const control = screen.getByRole("combobox", { name: "Fruit" });
    await pickOption(user, control, "Date");
    expect((control as HTMLButtonElement).value).toBe("date");
    await user.click(control);
    const chosen = screen.getByRole("option", { selected: true });
    expect(chosen.textContent).toBe("Date");
    expect(screen.getByRole("option", { name: "Cherry" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
  });

  it("keeps the search out of the field around the select", async () => {
    const user = userEvent.setup();
    render(
      <Field label="Fruit" hint="Pick one" error="Missing">
        <Select value="" onChange={() => undefined} searchable>
          <option value="">None</option>
          <option value="apple">Apple</option>
        </Select>
      </Field>,
    );
    const control = screen.getByRole("combobox", { name: "Fruit" });
    await user.click(control);
    const search = screen.getByRole("combobox", { name: "Search options" });
    // One id each: the label names the select, never the search in its list.
    expect(search.id).not.toBe(control.id);
    expect(document.querySelectorAll(`[id="${control.id}"]`)).toHaveLength(1);
    expect(search.hasAttribute("aria-invalid")).toBe(false);
  });

  it("offers a search field for long lists", async () => {
    const user = userEvent.setup();
    render(<Fruit initial="apple" count={20} />);
    const control = screen.getByRole("combobox", { name: "Fruit" });
    await user.click(control);
    const search = screen.getByRole("combobox", { name: "Search options" });
    expect(document.activeElement).toBe(search);
    await user.keyboard("fruit 1");
    const list = screen.getByRole("listbox", { name: "Fruit" });
    expect(
      within(list)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(Array.from({ length: 10 }, (_, i) => `Fruit 1${i}`));
    await user.keyboard("{ArrowDown}{Enter}");
    expect((control as HTMLButtonElement).value).toBe("fruit 11");
    expect(document.activeElement).toBe(control);
  });

  it("searches a long list for the whole word typed on the closed control", async () => {
    const user = userEvent.setup();
    render(<Fruit initial="apple" count={20} />);
    const control = screen.getByRole("combobox", { name: "Fruit" });
    act(() => control.focus());
    await user.keyboard("blue");
    const search = screen.getByRole("combobox", { name: "Search options" }) as HTMLInputElement;
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe("blue");
    expect(optionLabels(control)).toEqual(["Blueberry"]);
    await user.keyboard("{Enter}");
    expect((control as HTMLButtonElement).value).toBe("blueberry");
  });

  it("shows groups and closes before a surrounding dialog on Escape", async () => {
    const user = userEvent.setup();
    let closed = false;
    render(
      <Grouped
        onClose={() => {
          closed = true;
        }}
      />,
    );
    const control = screen.getByRole("combobox", { name: "Letter" });
    expect(optionLabels(control)).toEqual(["A", "B"]);
    await user.click(control);
    expect(screen.getByRole("group", { name: "Second" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(control.getAttribute("aria-expanded")).toBe("false");
    expect(closed).toBe(false);
  });

  it("takes the active option on Tab and lets the key through to a surrounding handler", async () => {
    const user = userEvent.setup();
    const keys: string[] = [];
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: records the keys that reach it
      <div onKeyDown={(event) => keys.push(event.key)}>
        <Fruit initial="apple" />
      </div>,
    );
    const control = screen.getByRole("combobox", { name: "Fruit" });
    control.focus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(keys).toEqual([]);
    await user.keyboard("{Tab}");
    expect(keys).toEqual(["Tab"]);
    expect(control.getAttribute("aria-expanded")).toBe("false");
    expect((control as HTMLButtonElement).value).toBe("banana");
  });

  it("returns focus from the search field to the control when a click outside closes it", async () => {
    const user = userEvent.setup();
    render(<Fruit initial="apple" count={20} />);
    const control = screen.getByRole("combobox", { name: "Fruit" });
    await user.click(control);
    const search = screen.getByRole("combobox", { name: "Search options" });
    expect(document.activeElement).toBe(search);
    expect(isInsideSelectPopup(search)).toBe(true);
    expect(isInsideSelectPopup(control)).toBe(false);
    await user.keyboard("nothing like it");
    // The note sits beside the list, not among its options.
    const note = screen.getByText("No matching options");
    expect(screen.getByRole("listbox").contains(note)).toBe(false);
    fireEvent.pointerDown(document.body);
    expect(control.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(control);
  });

  it("submits the option it shows with a form", () => {
    render(<Fruit initial="kiwi" />);
    const form = screen.getByRole("form", { name: "Order" }) as HTMLFormElement;
    // No option has that value: the first one is shown, and sent.
    expect(new FormData(form).get("fruit")).toBe("apple");
  });

  it("opens a long list as a sheet from the bottom on a phone, a short one by the control", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === PHONE_QUERY,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug"];
    const { rerender } = render(
      <Select aria-label="Monat" value="Jan" onChange={() => {}}>
        {months.map((month) => (
          <option key={month} value={month}>
            {month}
          </option>
        ))}
      </Select>,
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Monat" }));
    const popup = document.querySelector("[data-select-popup]");
    expect(popup?.hasAttribute("data-sheet")).toBe(true);
    // Still a popup to the guard rules: the sheet is a placement, not another kind of box.
    expect(popup?.getAttribute("data-layout")).toBe("popup");
    await userEvent.keyboard("{Escape}");
    rerender(
      <Select aria-label="Monat" value="Jan" onChange={() => {}}>
        {months.slice(0, 3).map((month) => (
          <option key={month} value={month}>
            {month}
          </option>
        ))}
      </Select>,
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Monat" }));
    expect(document.querySelector("[data-select-popup]")?.hasAttribute("data-sheet")).toBe(false);
  });

  it("sets code in the monospaced font, in the control and its list", async () => {
    render(
      <Select aria-label="Feld" mono value="a" onChange={() => {}}>
        <option value="a">host.name</option>
      </Select>,
    );
    const control = screen.getByRole("combobox", { name: "Feld" });
    expect(control.className).toBe("select select--mono");
    await userEvent.click(control);
    expect(screen.getByRole("listbox").closest(".select-popup--mono")).not.toBeNull();
  });

  it("shows an option's detail in the open list only, as part of the option's name", async () => {
    render(
      <Select aria-label="Folder" value="sales" onChange={() => {}}>
        <option value="sales" data-detail={12}>
          Sales
        </option>
        <option value="none">None</option>
      </Select>,
    );
    const control = screen.getByRole("combobox", { name: "Folder" });
    expect(control.textContent).not.toContain("12");
    await userEvent.click(control);
    expect(screen.getByRole("option", { name: "Sales 12" })).not.toBeNull();
    expect(screen.getByRole("option", { name: "None" })).not.toBeNull();
  });
});
