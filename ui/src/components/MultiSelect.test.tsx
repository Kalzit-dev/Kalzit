import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n/i18n";
import { stubPhone } from "../test/matchMedia";
import { Dialog } from "./Dialog";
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
    // There is nothing to select.
    expect(screen.queryByRole("menuitem", { name: "Select all" })).toBeNull();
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

  it("selects exactly the options, and never says all with a value the list does not have", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Regions initial={["old", "north"]} onChange={onChange} />);
    await user.click(button());
    for (const name of ["East", "South", "West"]) {
      await user.click(screen.getByRole("menuitemcheckbox", { name }));
    }
    expect(screen.getByRole("button", { name: "Regions: 5 values" })).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: "Select all" }));
    expect(onChange).toHaveBeenLastCalledWith(["north", "east", "south", "west"]);
    expect(screen.getByRole("button", { name: "Regions: All" })).toBeTruthy();
  });

  it("offers no matches to select where there is none", async () => {
    const user = userEvent.setup();
    render(<Regions allowCustom />);
    await user.click(button());
    await user.keyboard("zz");
    expect(screen.queryByRole("menuitem", { name: "Select all matches" })).toBeNull();
  });

  it("leaves the focus on an entry when a longer list arrives", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Regions />);
    await user.click(button());
    await user.keyboard("{ArrowDown}{ArrowDown}");
    const entry = screen.getByRole("menuitemcheckbox", { name: "North" });
    expect(document.activeElement).toBe(entry);
    const more = Array.from({ length: 8 }, (_, i) => ({ value: `r${i}`, label: `r${i}` }));
    rerender(<Regions options={[...REGIONS, ...more]} />);
    expect(screen.getByRole("searchbox")).toBeTruthy();
    expect(document.activeElement).toBe(entry);
  });

  it("gives the focus back when a scroll moves its button away", async () => {
    const user = userEvent.setup();
    render(<Regions />);
    await user.click(button());
    vi.spyOn(button(), "getBoundingClientRect").mockReturnValue(new DOMRect(0, 40, 80, 24));
    fireEvent.scroll(document);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("stays a menu of its own inside a dialog", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Dialog title="Filter" onClose={onClose}>
        <Regions allowCustom />
        <button type="button">After</button>
      </Dialog>,
    );
    await user.click(button());
    await user.keyboard("no{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button());
    // Tab in the menu goes back to its button, inside the dialog.
    await user.click(button());
    await user.keyboard("{Tab}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    // What was searched is no input the dialog keeps: Escape closes it at once.
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  const SOURCES = [
    { value: "site", label: "Site metrics", detail: "PostgreSQL", leading: <i data-testid="pg" /> },
    { value: "shop", label: "Shop", detail: "MongoDB" },
    { value: "hr", label: "People", disabledReason: "Not open to AI" },
  ];
  const item = (name: string | RegExp) => screen.getByRole("menuitemcheckbox", { name });

  it("shows a mark and a detail per entry, and why one cannot be chosen", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Regions options={SOURCES} initial={["site"]} onChange={onChange} />);
    // The mark of the one that is chosen, before its name.
    expect(button().contains(screen.getByTestId("pg"))).toBe(true);
    await user.click(button());
    expect(item(/^Site metrics.*PostgreSQL$/).querySelector("i")).not.toBeNull();
    const people = item(/^People ?Not open to AI/);
    expect(people.getAttribute("aria-disabled")).toBe("true");
    await user.click(people);
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("menuitem", { name: "Select all" }));
    expect(onChange).toHaveBeenLastCalledWith(["site", "shop"]);
  });

  it("lets a chosen entry go that can no longer be chosen", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Regions options={SOURCES} initial={["hr"]} onChange={onChange} />);
    await user.click(button());
    expect(item("People").hasAttribute("aria-disabled")).toBe(false);
    await user.click(item("People"));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("stops at the largest number and says so; the chosen ones can still be taken away", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Regions initial={["north"]} max={2} maxHint="At most 2 regions." onChange={onChange} />,
    );
    await user.click(button());
    // All four are more than may be chosen.
    expect(screen.queryByRole("menuitem", { name: "Select all" })).toBeNull();
    expect(screen.queryByText("At most 2 regions.")).toBeNull();
    await user.click(item("East"));
    expect(screen.getByText("At most 2 regions.").getAttribute("role")).toBe("status");
    expect(item("South").getAttribute("aria-disabled")).toBe("true");
    expect(item("South").title).toBe("At most 2 regions.");
    await user.click(item("South"));
    expect(onChange).toHaveBeenCalledTimes(1);
    await user.click(item("North"));
    expect(onChange).toHaveBeenLastCalledWith(["east"]);
    expect(item("South").hasAttribute("aria-disabled")).toBe(false);
  });

  it("takes a summary of its own, and is text where there is nothing to choose", () => {
    const sole = SOURCES.slice(0, 1);
    const { rerender } = render(
      <MultiSelect
        label="Sources"
        value={["site", "shop"]}
        options={SOURCES}
        onChange={() => undefined}
        summary="2 sources"
      />,
    );
    expect(screen.getByRole("button", { name: "Sources: 2 sources" })).toBeTruthy();
    const one = (value: string[]) => (
      <MultiSelect
        label="Sources"
        value={value}
        options={sole}
        onChange={() => undefined}
        soleAsText
      />
    );
    rerender(one(["site"]));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Site metrics").parentElement?.textContent).toBe(
      "Sources: Site metrics",
    );
    // Not chosen yet, there is something to choose.
    rerender(one([]));
    expect(screen.getByRole("button", { name: /^Sources: / })).toBeTruthy();
  });

  it("keeps the label and the hint of its field, and its own description, as text", () => {
    render(
      <>
        <Field label="Source" hint="Read only.">
          <MultiSelect
            label="Source"
            value={["site"]}
            options={SOURCES.slice(0, 1)}
            onChange={() => undefined}
            soleAsText
            describedBy="more"
          />
        </Field>
        <p id="more">The only one there is.</p>
      </>,
    );
    const text = screen.getByLabelText("Source");
    expect(text.textContent).toBe("Site metrics");
    const described = (text.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual(["Read only.", "The only one there is."]);
  });

  it("offers all only where all may be chosen, and lets one go on from there", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const select = (value: string[], max: number) => (
      <MultiSelect
        label="Sources"
        value={value}
        options={SOURCES}
        all={{ value: "$all", label: "Every source" }}
        max={max}
        onChange={onChange}
      />
    );
    const { rerender } = render(select(["site"], 2));
    await user.click(screen.getByRole("button", { name: /^Sources: / }));
    expect(screen.queryByRole("menuitemcheckbox", { name: "Every source" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Select all" })).toBeNull();
    rerender(select(["site"], 3));
    expect(item("Every source")).toBeTruthy();
    // Chosen already (a stored value), it can be left, whatever the number.
    rerender(select(["$all"], 1));
    expect(item("Every source").getAttribute("aria-checked")).toBe("true");
    await user.click(item(/^Shop/));
    expect(onChange).toHaveBeenLastCalledWith(["shop"]);
  });
});
