import { act, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n/i18n";
import { FitList, fitRows, type LinkLook } from "./FitList";
import { Row } from "./List";
import { StartBlock } from "./StartBlock";

/** Rows of 36 px, `columns` side by side, as the browser would lay them out. */
const laidOut = (count: number, columns = 1) =>
  Array.from({ length: count }, (_, index) => {
    const top = Math.floor(index / columns) * 36;
    return { top, bottom: top + 36 };
  });

const rowsIn = (options: Partial<Parameters<typeof fitRows>[0]>) =>
  fitRows({ room: 0, foot: 36, rows: [], hasHead: true, named: false, ...options });

describe("which rows fit", () => {
  it("shows every row in enough room, and nothing about a rest", () => {
    expect(rowsIn({ room: 180, rows: laidOut(5) })).toEqual({ shown: 5, all: 5, rest: "none" });
  });

  it("gives the last line to the rest while three lines stay above it", () => {
    expect(rowsIn({ room: 179, rows: laidOut(5) })).toEqual({ shown: 3, all: 5, rest: "foot" });
  });

  it("puts the rest into the title line where a line below would leave fewer than three", () => {
    expect(rowsIn({ room: 80, rows: laidOut(5) })).toEqual({ shown: 2, all: 5, rest: "head" });
  });

  it("keeps the line below without a title line to use, and always the first row", () => {
    expect(rowsIn({ room: 80, rows: laidOut(5), hasHead: false })).toEqual({
      shown: 1,
      all: 5,
      rest: "foot",
    });
    expect(rowsIn({ room: 20, rows: laidOut(5) })).toEqual({ shown: 1, all: 5, rest: "head" });
  });

  it("counts lines, not rows, where rows stand side by side", () => {
    expect(rowsIn({ room: 80, rows: laidOut(9, 3) })).toEqual({ shown: 6, all: 9, rest: "head" });
  });

  it("names rows that were never given", () => {
    expect(rowsIn({ room: 400, rows: laidOut(5), total: 12 })).toEqual({
      shown: 5,
      all: 12,
      rest: "foot",
    });
  });

  it("shows a link of its own words where everything fits: below, else in the title line", () => {
    expect(rowsIn({ room: 216, rows: laidOut(5), named: true }).rest).toBe("foot");
    expect(rowsIn({ room: 200, rows: laidOut(5), named: true }).rest).toBe("head");
    expect(rowsIn({ room: 200, rows: laidOut(5), named: true, hasHead: false }).rest).toBe("none");
  });

  it("shows every row before anything has a size", () => {
    expect(rowsIn({ rows: laidOut(5) })).toEqual({ shown: 5, all: 5, rest: "none" });
  });
});

/** Two rows, and five once the window says "grow": a change this part draws by itself. */
function Growing() {
  const [names, setNames] = useState(["One", "Two"]);
  useEffect(() => {
    const grow = () => setNames(["One", "Two", "Three", "Four", "Five"]);
    window.addEventListener("grow", grow);
    return () => window.removeEventListener("grow", grow);
  }, []);
  return names.map((name) => <Row key={name} title={name} />);
}

describe("FitList", () => {
  let room = 0;
  let resized: () => void = () => undefined;
  let frames: FrameRequestCallback[] = [];

  /** jsdom lays nothing out: rows of 36 px one below the other, in a place of `room` pixels. */
  beforeEach(() => {
    setLanguage("en");
    const indexOf = (row: HTMLElement) =>
      Array.from(row.parentElement?.children ?? []).indexOf(row);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches(".fit-list") ? room : 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches(".list__row, .fit-list__foot") ? 36 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches(".list__row") ? indexOf(this) * 36 : 0;
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          // The kit's other parts have observers too; only the list's asks for a frame.
          const before = resized;
          resized = () => {
            before();
            callback();
          };
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
      frames.push(callback),
    );
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
  });

  afterEach(() => {
    resized = () => undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const link: LinkLook = (look) => <a href="/dashboards" {...look} />;
  const rows = ["One", "Two", "Three", "Four", "Five"].map((name) => (
    <Row key={name} title={name} />
  ));
  const visible = () =>
    screen
      .getAllByRole("listitem")
      .filter((row) => !row.hasAttribute("data-unfit"))
      .map((row) => row.textContent);

  it("hides the rows that do not fit and says below how many there are", () => {
    room = 150;
    render(<FitList link={link}>{rows}</FitList>);
    expect(visible()).toEqual(["One", "Two", "Three"]);
    expect(screen.getByRole("link", { name: "2 more" }).getAttribute("href")).toBe("/dashboards");
  });

  it("says it in words without a link", () => {
    room = 150;
    render(<FitList>{rows}</FitList>);
    expect(screen.getByText("2 more")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("measures a new size in the next frame, not while the size is being reported", () => {
    room = 150;
    render(<FitList link={link}>{rows}</FitList>);
    room = 180;
    act(() => resized());
    expect(visible()).toHaveLength(3);
    act(() => {
      for (const frame of frames.splice(0)) {
        frame(0);
      }
    });
    expect(visible()).toHaveLength(5);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("follows rows that come and go", () => {
    room = 150;
    const { rerender } = render(<FitList link={link}>{rows}</FitList>);
    rerender(<FitList link={link}>{rows.slice(0, 4)}</FitList>);
    expect(visible()).toHaveLength(4);
    expect(screen.queryByRole("link")).toBeNull();
  });

  const drawFrames = () =>
    act(() => {
      for (const frame of frames.splice(0)) {
        frame(0);
      }
    });

  it("still says how many more there are in the title line when nothing leads to them", () => {
    room = 80;
    render(
      <StartBlock title="Favorites">
        <FitList>{rows}</FitList>
      </StartBlock>,
    );
    expect(screen.getByText("3 more").closest(".start-block__head")).not.toBeNull();
    expect(screen.queryByText("All 5")).toBeNull();
  });

  it("measures rows that change without the list being drawn again", async () => {
    room = 150;
    render(
      <FitList link={link}>
        <Growing />
      </FitList>,
    );
    drawFrames();
    expect(visible()).toHaveLength(2);
    act(() => void window.dispatchEvent(new Event("grow")));
    await waitFor(() => expect(frames.length).toBeGreaterThan(0));
    drawFrames();
    expect(visible()).toEqual(["One", "Two", "Three"]);
    expect(screen.getByRole("link", { name: "2 more" })).toBeTruthy();
  });

  it("gives the focus of a row that no longer fits to the block's title", async () => {
    room = 180;
    render(
      <StartBlock title="Favorites">
        <FitList>
          {["One", "Two", "Three", "Four", "Five"].map((name) => (
            <Row key={name} title={<a href={`/${name}`}>{name}</a>} />
          ))}
        </FitList>
      </StartBlock>,
    );
    screen.getByRole("link", { name: "Two" }).focus();
    room = 80;
    act(() => resized());
    drawFrames();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Two" }));
    room = 40;
    act(() => resized());
    drawFrames();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Favorites" })),
    );
  });

  it("gives a cut name its whole text as a tooltip while it is cut", () => {
    let width = 80;
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    const { container } = render(<FitList>{rows.slice(0, 1)}</FitList>);
    const title = container.querySelector<HTMLElement>(".list__title");
    expect(title?.title).toBe("One");
    width = 100;
    act(() => resized());
    drawFrames();
    expect(title?.hasAttribute("title")).toBe(false);
  });

  it("puts the way to all of them into the title line of a small block", () => {
    room = 80;
    render(
      <StartBlock title="Favorites">
        <FitList link={link}>{rows}</FitList>
      </StartBlock>,
    );
    expect(visible()).toEqual(["One", "Two"]);
    const all = screen.getByRole("link", { name: "All 5" });
    expect(all.closest(".start-block__head")).not.toBeNull();
  });
});
