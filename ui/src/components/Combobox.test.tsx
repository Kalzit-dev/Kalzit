import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Combobox, ComboboxField, ComboboxList, ComboboxPopup } from "./Combobox";
import { Field } from "./Field";
import { type ComboboxSettings, useCombobox } from "./useCombobox";

interface City {
  key: string;
  name: string;
  disabled?: boolean;
  dim?: boolean;
}

const CITIES: City[] = [
  { key: "berlin", name: "Berlin" },
  { key: "bern", name: "Bern", disabled: true },
  { key: "graz", name: "Graz", dim: true },
  { key: "wien/1", name: "Wien" },
];

function Cities({
  onChoose = () => undefined,
  grouped = false,
  ...settings
}: {
  onChoose?: (key: string) => void;
  grouped?: boolean;
} & Partial<Pick<ComboboxSettings<City>, "open" | "onOpen" | "onEscape" | "selected">>) {
  const [text, setText] = useState("");
  const found = CITIES.filter((city) => city.name.toLowerCase().includes(text.toLowerCase()));
  const combobox = useCombobox({
    groups: grouped
      ? [
          { key: "de", heading: "Germany", options: found.filter((c) => c.key === "berlin") },
          { key: "other", heading: "Elsewhere", options: found.filter((c) => c.key !== "berlin") },
        ]
      : [{ key: "all", options: found }],
    onChoose: (city) => onChoose(city.key),
    search: text,
    ...settings,
  });
  return (
    <>
      <ComboboxField combobox={combobox} label="Find a city" value={text} onValueChange={setText} />
      <ComboboxList combobox={combobox} label="Cities" renderOption={(city) => city.name} />
    </>
  );
}

const field = () => screen.getByRole<HTMLInputElement>("combobox", { name: "Find a city" });
const option = (name: string) => screen.getByRole("option", { name });
const activeName = () =>
  document.getElementById(field().getAttribute("aria-activedescendant") ?? "")?.textContent;

describe("a combobox with its list", () => {
  it("wires the field to the list and marks the first entry", () => {
    render(<Cities />);
    expect(field().getAttribute("aria-expanded")).toBe("true");
    expect(field().getAttribute("aria-controls")).toBe(screen.getByRole("listbox").id);
    expect(field().getAttribute("aria-autocomplete")).toBe("list");
    expect(activeName()).toBe("Berlin");
    expect(option("Berlin").getAttribute("aria-selected")).toBe("true");
    expect(option("Bern").getAttribute("aria-disabled")).toBe("true");
    expect(option("Graz").getAttribute("data-dim")).toBe("true");
  });

  it("moves with the arrow keys, around the ends, and keeps the focus in the field", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(<Cities onChoose={onChoose} />);
    await user.tab();
    expect(document.activeElement).toBe(field());
    await user.keyboard("{ArrowDown}");
    expect(activeName()).toBe("Bern");
    // A disabled entry is read out, with why it cannot be chosen; Enter does nothing there.
    await user.keyboard("{Enter}");
    expect(onChoose).not.toHaveBeenCalled();
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(activeName()).toBe("Wien");
    await user.keyboard("{Enter}");
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("wien/1");
    expect(document.activeElement).toBe(field());
    // The list is no tab stop of its own.
    await user.tab();
    expect(screen.getByRole("listbox").contains(document.activeElement)).toBe(false);
  });

  it("starts at the best hit again when something else is typed", async () => {
    const user = userEvent.setup();
    render(<Cities />);
    await user.click(field());
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(activeName()).toBe("Graz");
    await user.keyboard("r");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Berlin",
      "Bern",
      "Graz",
    ]);
    expect(activeName()).toBe("Berlin");
    await user.keyboard("zz");
    expect(screen.queryAllByRole("option")).toEqual([]);
    expect(field().hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("follows the pointer and chooses with a click, the focus still in the field", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(<Cities onChoose={onChoose} />);
    await user.click(field());
    await user.hover(option("Graz"));
    expect(activeName()).toBe("Graz");
    await user.click(option("Graz"));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("graz");
    expect(document.activeElement).toBe(field());
    await user.click(option("Bern"));
    expect(onChoose).toHaveBeenCalledTimes(1);
  });

  it("names its groups and leaves out an empty one", async () => {
    const user = userEvent.setup();
    render(<Cities grouped />);
    expect(
      within(screen.getByRole("group", { name: "Elsewhere" }))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Bern", "Graz", "Wien"]);
    await user.type(field(), "wien");
    expect(screen.queryByRole("group", { name: "Germany" })).toBeNull();
  });

  it("leaves Enter to the input method while it composes", () => {
    const onChoose = vi.fn();
    render(<Cities onChoose={onChoose} />);
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onChoose).toHaveBeenCalledTimes(1);
  });

  it("chooses with the arrow keys where the list shows the choice, past disabled entries", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    const { rerender } = render(<Cities selected="berlin" onChoose={onChoose} />);
    await user.click(field());
    await user.keyboard("{ArrowDown}");
    expect(onChoose).toHaveBeenLastCalledWith("graz");
    // The pointer alone chooses nothing.
    await user.hover(option("Wien"));
    expect(activeName()).toBe("Berlin");
    expect(onChoose).toHaveBeenCalledTimes(1);
    rerender(<Cities selected={null} onChoose={onChoose} />);
    expect(field().hasAttribute("aria-activedescendant")).toBe(false);
    await user.keyboard("{ArrowUp}");
    expect(onChoose).toHaveBeenLastCalledWith("wien/1");
  });

  it("has its own id and name inside a field", () => {
    render(
      <Field label="Place" error="Missing">
        <Cities />
      </Field>,
    );
    expect(field().hasAttribute("aria-invalid")).toBe(false);
  });
});

function Popup() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const combobox = useCombobox({
    groups: [{ key: "all", options: CITIES }],
    onChoose: () => setOpen(false),
    search: text,
    open,
    onOpen: () => setOpen(true),
    onEscape: open ? () => setOpen(false) : undefined,
  });
  return (
    <Combobox onLeave={() => setOpen(false)}>
      <ComboboxField combobox={combobox} label="Find a city" value={text} onValueChange={setText} />
      <ComboboxPopup open={open}>
        <ComboboxList combobox={combobox} label="Cities" renderOption={(city) => city.name} />
        <button type="button">All cities</button>
      </ComboboxPopup>
    </Combobox>
  );
}

describe("a combobox with a popup", () => {
  it("opens with an arrow key, closes with Escape, then leaves Escape alone", async () => {
    const user = userEvent.setup();
    const outside = vi.fn();
    document.body.addEventListener("keydown", outside);
    render(<Popup />);
    await user.click(field());
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(field().hasAttribute("aria-controls")).toBe(false);
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("listbox", { name: "Cities" })).toBeTruthy();
    expect(activeName()).toBe("Berlin");
    outside.mockClear();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(outside).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(outside).toHaveBeenCalledTimes(1);
    document.body.removeEventListener("keydown", outside);
  });

  it("stays open for its own buttons and closes when the focus leaves", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Popup />
        <button type="button">After</button>
      </>,
    );
    await user.click(field());
    await user.keyboard("{ArrowDown}");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "All cities" }));
    expect(screen.getByRole("listbox")).toBeTruthy();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "After" }));
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
