import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Held } from "../shell/Held";
import { List, Row } from "./List";
import { countShares, ListArea, ListStep, listRoom, shareColumns } from "./ListArea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "./Table";

/** Boxes of one width, and the observers that hear when it changes. */
function boxes(width: number) {
  const heard = new Set<(entries: []) => void>();
  let now = width;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly tell: (entries: []) => void) {}
      observe() {
        heard.add(this.tell);
      }
      unobserve() {}
      disconnect() {
        heard.delete(this.tell);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => now);
  return (next: number) =>
    act(() => {
      now = next;
      for (const tell of heard) tell([]);
    });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const heads = () => screen.getAllByRole("columnheader").map((head) => head.textContent);
const columns = () => screen.getByRole("table").style.getPropertyValue("--columns");

function Sources() {
  return (
    <TableScroll title="Datenquellen">
      <Table shared>
        <TableHead>
          <TableRow>
            <TableHeader share="name">Name</TableHeader>
            <TableHeader numeric>Dashboards</TableHeader>
            <TableHeader step={2}>Adresse</TableHeader>
            <TableHeader step={3}>Angelegt</TableHeader>
            <TableHeader actions>
              <span className="visually-hidden">Aktionen</span>
            </TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell>
              Lager <ListStep until={2}>db.example</ListStep>
            </TableCell>
            <TableCell numeric>4</TableCell>
            <TableCell step={2}>db.example</TableCell>
            <TableCell step={3}>heute</TableCell>
            <TableCell actions />
          </TableRow>
        </TableBody>
      </Table>
    </TableScroll>
  );
}

describe("the room of a list", () => {
  it("has three steps: 1152, 1500 and 2600 px of its own width", () => {
    const at = (px: number) => listRoom(px / 16);
    expect([at(0), at(1151), at(1152), at(1499), at(1500), at(2599), at(2600)]).toEqual([
      0, 0, 1, 1, 2, 2, 3,
    ]);
  });

  it("brings the columns of a step, and takes them away again", () => {
    const resize = boxes(1100);
    render(<Sources />);
    expect(heads()).toEqual(["Name", "Dashboards", "Aktionen"]);
    // What later has a column of its own stands under the name until then, never twice.
    expect(screen.getAllByText(/db\.example/)).toHaveLength(1);
    const box = screen.getByRole("table").parentElement as HTMLElement;
    expect(box.dataset.listRoom).toBeUndefined();

    resize(1500);
    expect(heads()).toEqual(["Name", "Dashboards", "Adresse", "Aktionen"]);
    expect(screen.getAllByText(/db\.example/)).toHaveLength(1);
    expect(box.dataset.listRoom).toBe("2");

    resize(2600);
    expect(heads()).toEqual(["Name", "Dashboards", "Adresse", "Angelegt", "Aktionen"]);
    expect(screen.getByRole("row", { name: /Lager/ }).children).toHaveLength(5);

    resize(1200);
    expect(heads()).toEqual(["Name", "Dashboards", "Aktionen"]);
    expect(box.dataset.listRoom).toBe("1");
  });

  it("counts the shares: two for the name, half a one for controls, as columns come and go", async () => {
    const resize = boxes(1200);
    render(<Sources />);
    expect(columns()).toBe("3.5");
    resize(2600);
    await vi.waitFor(() => expect(columns()).toBe("5.5"));
  });

  it("writes nothing on a table without room for columns, and counts as soon as there is some", () => {
    const resize = boxes(1100);
    render(<Sources />);
    const table = screen.getByRole("table");
    expect(table.hasAttribute("style")).toBe(false);
    expect(table.dataset.columns).toBeUndefined();
    // In the same render as its room, not a moment later: the first picture has its widths.
    resize(1500);
    expect(table.dataset.columns).toBe("");
    expect(columns()).toBe("4.5");
  });

  it("puts numbers at the end of their column, heading and values", () => {
    render(<Sources />);
    expect(screen.getByRole("columnheader", { name: "Dashboards" }).className).toBe(
      "table__number",
    );
    expect(screen.getByRole("cell", { name: "4" }).className).toContain("table__number");
  });
});

describe("shareColumns", () => {
  it("keeps a table's own way to share and needs a header row", () => {
    const table = document.createElement("table");
    expect(shareColumns(table)).toBeUndefined();
    table.innerHTML =
      '<thead><tr><th data-share="fit"></th><th data-share="name"></th><th></th></tr></thead>';
    expect(countShares(table.querySelectorAll("th"))).toBe(3.5);
    const end = shareColumns(table);
    expect(table.dataset.columns).toBe("");
    if (typeof end === "function") end();
    table.dataset.columns = "own";
    const again = shareColumns(table);
    expect(table.dataset.columns).toBe("own");
    expect(table.style.getPropertyValue("--columns")).toBe("3");
    if (typeof again === "function") again();
  });
});

describe("List in columns", () => {
  const facts = (list: HTMLElement) =>
    [...list.querySelectorAll(".list__fact-group, .list__facts-run > .list__fact")].map(
      (one) => one.textContent,
    );

  it("keeps the place of a fact a row does not have, and adds the facts of a step", () => {
    const resize = boxes(1000);
    render(
      <ListArea>
        <List columns label="Personen">
          <Row title="Mira" facts={[["Admin", "Technik"], null, { text: "heute", step: 2 }]} />
        </List>
      </ListArea>,
    );
    const list = screen.getByRole("list", { name: "Personen" });
    // One run while there is no room for columns: nothing in it says that a fact is missing.
    expect(list.className).toBe("list");
    expect(list.textContent).toBe("MiraAdmin · Technik");
    resize(1200);
    expect(list.className).toBe("list list--columns");
    expect(facts(list)).toEqual(["Admin · Technik", ""]);
    resize(1600);
    expect(facts(list)).toEqual(["Admin · Technik", "", " · heute"]);
  });

  it("has its columns in the render that shows it, when it waited hidden", () => {
    boxes(1200);
    // As in a browser: a box in a hidden part has no width. No observer tells of it here.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.closest("[hidden]") === null ? 1200 : 0;
    });
    const page = (shown: boolean) => (
      <Held until={shown}>
        <ListArea>
          <List columns label="Personen">
            <Row title="Mira" facts={["Admin"]} />
          </List>
        </ListArea>
      </Held>
    );
    const { rerender } = render(page(false));
    const list = screen.getByRole("list", { name: "Personen", hidden: true });
    expect(list.className).toBe("list");
    rerender(page(true));
    expect(list.className).toBe("list list--columns");
  });
});
