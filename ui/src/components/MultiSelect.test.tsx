import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n/i18n";
import { stubPhone } from "../test/matchMedia";
import { Field } from "./Field";
import { MultiSelect, type MultiSelectProps } from "./MultiSelect";

const REGIONS = ["North", "East", "South", "West"].map((label) => ({
  value: label.toLowerCase(),
  label,
}));

function Regions({
  initial = [],
  error,
  ...props
}: Partial<MultiSelectProps> & { initial?: string[]; error?: string }) {
  const [value, setValue] = useState<string[]>(initial);
  return (
    <Field label="Regions" hint="Where it runs" error={error}>
      <MultiSelect
        label="Regions"
        options={REGIONS}
        {...props}
        value={value}
        onChange={(next) => {
          setValue(next);
          props.onChange?.(next);
        }}
      />
    </Field>
  );
}

const button = () => screen.getByRole("button", { name: /^Regions: / });

describe("MultiSelect", () => {
  afterEach(() => setLanguage("en"));

  it("summarizes the value and keeps the options' order", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Regions initial={["south"]} onChange={onChange} />);
    expect(button().getAttribute("aria-expanded")).toBe("false");
    await user.click(screen.getByRole("button", { name: "Regions: South" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "North" }));
    expect(onChange).toHaveBeenLastCalledWith(["north", "south"]);
    await user.click(screen.getByRole("menuitemcheckbox", { name: "West" }));
    expect(screen.getByRole("button", { name: "Regions: North, South +1" })).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: "Select all" }));
    expect(screen.getByRole("button", { name: "Regions: All" })).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: "None" }));
    expect(screen.getByRole("button", { name: "Regions: No value" })).toBeTruthy();
  });

  it("has an entry of its own for all, which no other value joins", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Regions initial={["north"]} onChange={onChange} all={{ value: "*", label: "All" }} />);
    await user.click(button());
    await user.click(screen.getByRole("menuitemcheckbox", { name: "All" }));
    expect(onChange).toHaveBeenLastCalledWith(["*"]);
    await user.click(screen.getByRole("menuitemcheckbox", { name: "East" }));
    expect(onChange).toHaveBeenLastCalledWith(["east"]);
  });

  it("never claims all of a list that is cut short", async () => {
    const user = userEvent.setup();
    render(<Regions initial={REGIONS.map((region) => region.value)} truncated />);
    await user.click(screen.getByRole("button", { name: "Regions: 4 values" }));
    expect(screen.queryByRole("menuitem", { name: "Select all" })).toBeNull();
  });

  it("uses a typed value where that is allowed", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Regions onChange={onChange} allowCustom />);
    await user.click(button());
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Search values" }));
    await user.keyboard("centre{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(["centre"]);
  });

  it("works from the keyboard and returns the focus on Escape", async () => {
    const user = userEvent.setup();
    render(<Regions />);
    await user.tab();
    expect(document.activeElement).toBe(button());
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown} ");
    expect(screen.getByRole("button", { name: "Regions: North" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("reads the field's hint and error with the button", () => {
    render(<Regions error="Choose at least one." />);
    const ids = (button().getAttribute("aria-describedby") ?? "").split(" ");
    const read = ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
    expect(read).toContain("Choose at least one.");
  });

  it("tells an empty list from a search without a match, in German too", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Regions options={[]} />);
    await user.click(button());
    expect(screen.getByRole("menu").textContent).toContain("No values");
    unmount();
    setLanguage("de");
    const { unmount: close } = render(<Regions options={[]} />);
    await user.click(screen.getByRole("button", { name: "Regions: Kein Wert" }));
    expect(screen.getByRole("menu").textContent).toContain("Keine Werte vorhanden");
    close();
    const many = Array.from({ length: 12 }, (_, i) => ({ value: `h${i}`, label: `h${i}` }));
    render(<Regions options={many} />);
    await user.click(button());
    await user.type(screen.getByRole("searchbox", { name: "Werte suchen" }), "zz");
    expect(screen.getByRole("menu").textContent).toContain("Keine Treffer");
  });

  it("keeps a value outside the options in the list until the menu closes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Regions initial={["old"]} onChange={onChange} />);
    await user.click(button());
    const old = screen.getByRole("menuitemcheckbox", { name: "old" });
    await user.click(old);
    expect(onChange).toHaveBeenLastCalledWith([]);
    // Unticked by mistake: the row and the focus are still there, and it can be ticked again.
    expect(document.activeElement).toBe(screen.getByRole("menuitemcheckbox", { name: "old" }));
    await user.keyboard(" ");
    expect(onChange).toHaveBeenLastCalledWith(["old"]);
    await user.keyboard(" {Escape}");
    await user.click(button());
    expect(screen.queryByRole("menuitemcheckbox", { name: "old" })).toBeNull();
  });

  it("goes back to the search after a typed value was used", async () => {
    const user = userEvent.setup();
    render(<Regions allowCustom />);
    await user.click(button());
    await user.keyboard("centre");
    await user.click(screen.getByRole("menuitem", { name: /centre/ }));
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  it("announces what the search finds, and selects the matches only", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Regions initial={["west"]} onChange={onChange} allowCustom />);
    await user.click(button());
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    await user.keyboard("TH");
    expect(status.textContent).toBe("Matches: 2");
    await user.click(screen.getByRole("menuitem", { name: "Select all matches" }));
    expect(onChange).toHaveBeenLastCalledWith(["north", "south", "west"]);
  });

  it("finds a text however its accents are stored", async () => {
    const user = userEvent.setup();
    const options = [{ value: "k", label: "Ko\u0308ln" }];
    render(<Regions options={options} allowCustom />);
    await user.click(button());
    await user.keyboard("k\u00f6ln");
    expect(screen.getByRole("menuitemcheckbox")).toBeTruthy();
  });

  it("says that only the loaded values were searched when the list is cut short", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 12 }, (_, i) => ({ value: `h${i}`, label: `h${i}` }));
    render(<Regions options={many} truncated />);
    await user.click(button());
    await user.keyboard("zz");
    expect(screen.getByRole("status").textContent).toBe("No match in the values loaded so far");
  });

  it("gives the focus back to its button when a resize closes it", async () => {
    const user = userEvent.setup();
    render(<Regions />);
    await user.click(button());
    expect(document.activeElement).not.toBe(button());
    fireEvent(window, new Event("resize"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("is a sheet on a phone when the list is long, and stays open on a resize", async () => {
    stubPhone();
    const user = userEvent.setup();
    const many = Array.from({ length: 12 }, (_, i) => ({ value: `h${i}`, label: `h${i}` }));
    const { unmount } = render(<Regions options={many} />);
    await user.click(button());
    const sheet = screen.getByRole("menu").parentElement;
    expect(sheet?.hasAttribute("data-sheet")).toBe(true);
    // The keyboard on the screen that the search brings up resizes the window.
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("menu")).toBeTruthy();
    unmount();
    render(<Regions />);
    await user.click(button());
    expect(screen.getByRole("menu").parentElement?.hasAttribute("data-sheet")).toBe(false);
  });

  it("gives its button to a ref", () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Regions ref={ref} />);
    expect(ref.current).toBe(button());
  });
});
