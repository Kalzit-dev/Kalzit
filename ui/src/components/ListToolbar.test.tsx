import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { stubPhone } from "../test/matchMedia";
import {
  FilterSheet,
  LabelledSelect,
  ListSearch,
  ListToolbar,
  ListToolbarEnd,
} from "./ListToolbar";

function Harness() {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("name");
  return (
    <>
      <ListToolbar label="Liste filtern">
        <ListSearch label="Name oder Art suchen" value={search} onChange={setSearch} />
        <LabelledSelect label="Sortieren" value={sort} onChange={setSort}>
          <option value="name">Name A–Z</option>
          <option value="changed">Zuletzt geändert</option>
        </LabelledSelect>
        <ListToolbarEnd>
          <button type="button">Alle testen</button>
        </ListToolbarEnd>
      </ListToolbar>
      <output>
        {search}|{sort}
      </output>
    </>
  );
}

describe("ListToolbar", () => {
  it("groups search, labelled selects and the list's actions in one named row", () => {
    render(<Harness />);
    const row = screen.getByRole("group", { name: "Liste filtern" });
    expect(row.classList.contains("list-toolbar")).toBe(true);
    const children = [...row.children].map((child) => child.className);
    expect(children).toEqual(["list-toolbar__search", "labelled-select", "list-toolbar__end"]);
  });

  it("names the search by its label and searches as one types", async () => {
    render(<Harness />);
    const search = screen.getByRole("searchbox", { name: "Name oder Art suchen" });
    expect(search.getAttribute("placeholder")).toBe("Name oder Art suchen");
    await userEvent.type(search, "sql");
    expect(screen.getByRole("status").textContent).toBe("sql|name");
  });

  it("empties the search with one button, there while something is typed", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const search = screen.getByRole<HTMLInputElement>("searchbox", {
      name: "Name oder Art suchen",
    });
    expect(screen.queryByRole("button", { name: "Clear the search field" })).toBeNull();
    await user.type(search, "sql");
    await user.click(screen.getByRole("button", { name: "Clear the search field" }));
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);
    expect(screen.queryByRole("button", { name: "Clear the search field" })).toBeNull();
  });

  it("names the select by the label inside its frame and chooses from it", async () => {
    render(<Harness />);
    const select = screen.getByRole("combobox", { name: "Sortieren" });
    expect(select.closest(".labelled-select")).not.toBeNull();
    await userEvent.click(select);
    await userEvent.click(screen.getByRole("option", { name: "Zuletzt geändert" }));
    expect(screen.getByRole("status").textContent).toBe("|changed");
  });

  it("has no group role without a name", () => {
    const { container } = render(
      <ListToolbar>
        <span>x</span>
      </ListToolbar>,
    );
    expect(container.querySelector(".list-toolbar")?.getAttribute("role")).toBeNull();
  });

  it("points the search at the list it searches", () => {
    render(<ListSearch label="Suchen" value="" onChange={() => {}} aria-controls="hits" />);
    expect(screen.getByRole("searchbox").getAttribute("aria-controls")).toBe("hits");
  });
});

function Filters({ onReset }: { onReset?: () => void }) {
  const [search, setSearch] = useState("sql");
  return (
    <FilterSheet
      count={search === "" ? 0 : 1}
      onReset={() => {
        setSearch("");
        onReset?.();
      }}
    >
      <ListSearch label="Search by name" value={search} onChange={setSearch} />
    </FilterSheet>
  );
}

describe("FilterSheet", () => {
  it("counts the filters on the button and shows them in a sheet named like it", async () => {
    render(<Filters />);
    expect(screen.queryByRole("searchbox")).toBeNull();
    const button = screen.getByRole("button", { name: "Filter (1)" });
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    await userEvent.click(button);
    const sheet = screen.getByRole("dialog", { name: "Filter" });
    const field = screen.getByRole("searchbox", { name: "Search by name" });
    expect(sheet.contains(field)).toBe(true);
    // The focus is in the sheet, but not in the field, whose keyboard would cover the rest; Tab
    // reaches the field next.
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(field);
    await userEvent.tab();
    expect(document.activeElement).toBe(field);
    // It applies at once, with the sheet still open; without a filter there is nothing to clear.
    await userEvent.clear(field);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Filter" }));
  });

  it("names the only filter set, and counts several", () => {
    const { rerender } = render(
      <FilterSheet count={1} chosen="Firing">
        <span>x</span>
      </FilterSheet>,
    );
    expect(screen.getByRole("button", { name: "Filter: Firing" })).toBeTruthy();
    rerender(
      <FilterSheet count={2} chosen="Firing">
        <span>x</span>
      </FilterSheet>,
    );
    expect(screen.getByRole("button", { name: "Filter (2)" })).toBeTruthy();
    rerender(
      <FilterSheet count={0} chosen="Firing">
        <span>x</span>
      </FilterSheet>,
    );
    expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();
  });

  it("clears the filters, closes, and gives the focus back to the button", async () => {
    let cleared = 0;
    render(
      <Filters
        onReset={() => {
          cleared += 1;
        }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(cleared).toBe(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Filter" }));
  });
});

function People({ result }: { result: string | null }) {
  const [role, setRole] = useState("all");
  return (
    <ListToolbar
      label="Personen filtern"
      tabs={<nav aria-label="Listen" />}
      filters={{
        count: role === "all" ? 0 : 1,
        chosen: "Bearbeiter",
        onReset: () => setRole("all"),
        controls: (
          <LabelledSelect label="Rolle" value={role} onChange={setRole}>
            <option value="all">Alle</option>
            <option value="editor">Bearbeiter</option>
          </LabelledSelect>
        ),
      }}
      result={result}
      actions={<button type="button">Exportieren</button>}
    >
      <ListSearch label="Person suchen" value="" onChange={() => undefined} />
    </ListToolbar>
  );
}

describe("ListToolbar with filters, a result and tabs", () => {
  it("shows the filters in the row on a wide screen, the tabs over it", () => {
    render(<People result="12 Personen" />);
    const row = screen.getByRole("group", { name: "Personen filtern" });
    expect([...row.children].map((child) => child.className)).toEqual([
      "list-toolbar__search",
      "labelled-select",
      "list-toolbar__result",
      "list-toolbar__end",
    ]);
    expect(row.contains(screen.getByRole("navigation", { name: "Listen" }))).toBe(false);
  });

  it("keeps one live region from loading to the number of entries", () => {
    const { rerender } = render(<People result={null} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    rerender(<People result="12 Personen" />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("12 Personen");
  });

  it("puts the filters behind one button on a phone and names the one that is set", async () => {
    stubPhone();
    render(<People result="12 Personen" />);
    expect(screen.queryByRole("combobox", { name: "Rolle" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Filter" }));
    const sheet = within(screen.getByRole("dialog", { name: "Filter" }));
    await userEvent.click(sheet.getByRole("combobox", { name: "Rolle" }));
    await userEvent.click(screen.getByRole("option", { name: "Bearbeiter" }));
    await userEvent.click(sheet.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    // The button says which filter is set and has the focus again, before and after clearing it.
    const button = screen.getByRole("button", { name: "Filter: Bearbeiter" });
    expect(document.activeElement).toBe(button);
    await userEvent.click(button);
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Filter" }));
  });
});
