import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { openLayerCount } from "../lib/layers";
import { stubPhone } from "../test/matchMedia";
import { MultiSelect } from "./MultiSelect";
import { Popover } from "./Popover";
import { Select } from "./Select";

function Why({ onClose }: { onClose?: (returnFocus: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  function close(returnFocus: boolean) {
    onClose?.(returnFocus);
    setOpen(false);
  }
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "why" : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        Warum?
      </button>
      <Popover open={open} onClose={close} anchorRef={buttonRef} id="why" title="Woher das kommt">
        <p>Deine Rolle: Bearbeiter</p>
        <button type="button">Mehr</button>
      </Popover>
      <button type="button">Danach</button>
    </>
  );
}

function WithLists({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [hosts, setHosts] = useState<string[]>([]);
  const [region, setRegion] = useState("r1");
  return (
    <>
      <button ref={ref} type="button">
        Anker
      </button>
      <Popover open onClose={onClose} anchorRef={ref} title="Filter">
        <MultiSelect
          label="Hosts"
          value={hosts}
          onChange={setHosts}
          options={[
            { value: "h1", label: "h1" },
            { value: "h2", label: "h2" },
          ]}
        />
        <Select aria-label="Region" searchable value={region} onChange={setRegion}>
          <option value="r1">r1</option>
          <option value="r2">r2</option>
        </Select>
      </Popover>
    </>
  );
}

function Level() {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button">
        Anker
      </button>
      <Popover open onClose={() => {}} anchorRef={ref} title="Oben" headingLevel={2}>
        <p>Text</p>
      </Popover>
    </>
  );
}

/** A wide popover with a hidden heading, lined up with its button's start or end. */
function Placed({ align }: { align: "start" | "end" }) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button">
        Filter
      </button>
      <Popover
        open
        onClose={() => {}}
        anchorRef={ref}
        title="Filter: Status"
        align={align}
        size="wide"
        hideTitle
      >
        <p>Text</p>
      </Popover>
    </>
  );
}

/** A tall box that is a sheet on a phone and starts at its first control. */
function Sheet({ marked = false }: { marked?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button">
        Anker
      </button>
      <Popover open onClose={() => {}} anchorRef={ref} title="Karte" initialFocus="control" sheet>
        <button type="button" tabIndex={-1}>
          Nur mit Pfeiltasten
        </button>
        <button type="button">Erster</button>
        <input aria-label="Suche" {...(marked ? { "data-autofocus": "" } : {})} />
      </Popover>
    </>
  );
}

/** Drawn at the end of the page, with a control that takes the focus. */
function Detached({ onClose }: { onClose?: (returnFocus: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <div data-testid="place">
      <button ref={buttonRef} type="button" onClick={() => setOpen(true)}>
        Zeitraum
      </button>
      <Popover
        open={open}
        onClose={(returnFocus) => {
          onClose?.(returnFocus);
          setOpen(false);
        }}
        anchorRef={buttonRef}
        title="Zeitraum"
        size="large"
        detached
        initialFocus={searchRef}
      >
        <input ref={searchRef} aria-label="Suche" />
        <button type="button">Anwenden</button>
      </Popover>
      <button type="button">Danach</button>
    </div>
  );
}

/** Opened by its own button and by a second one elsewhere, which can leave the page. */
function TwoOpeners() {
  const [open, setOpen] = useState(false);
  const [second, setSecond] = useState(true);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={buttonRef} type="button" onClick={() => setOpen(true)}>
        Oben
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={buttonRef}
        title="Neu"
        detached
        returnsToOpener
      >
        <button type="button" onClick={() => setOpen(false)}>
          Zeile
        </button>
        <button type="button" onClick={() => setSecond(false)}>
          Weg damit
        </button>
      </Popover>
      {second ? (
        <button type="button" onClick={() => setOpen(true)}>
          Unten
        </button>
      ) : null}
    </>
  );
}

/** Detached, and a sheet on a phone. */
function DetachedSheet() {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button">
        Anker
      </button>
      <Popover open onClose={() => {}} anchorRef={ref} title="Karte" size="large" detached sheet>
        <p>Text</p>
      </Popover>
    </>
  );
}

/** Its button stands in a frame that belongs to it, with a second control in the frame. */
function Framed({ onClose }: { onClose: (returnFocus: boolean) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={frame}>
        <span>Rahmen</span>
        <button ref={ref} type="button">
          Anker
        </button>
        <button type="button">Im Rahmen</button>
      </div>
      <Popover open onClose={onClose} anchorRef={ref} frameRef={frame} title="Karte">
        <p>Text</p>
      </Popover>
      <button type="button">Daneben</button>
    </>
  );
}

/** Opened by the pointer until its button is pressed, which moves the focus in. */
function ByHover({ onClose }: { onClose?: (returnFocus: boolean) => void }) {
  const [open, setOpen] = useState(true);
  const [pinned, setPinned] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <input aria-label="Woanders" />
      <button ref={buttonRef} type="button" onClick={() => setPinned(true)}>
        Problem
      </button>
      <Popover
        open={open}
        onClose={(returnFocus) => {
          onClose?.(returnFocus);
          setOpen(false);
        }}
        anchorRef={buttonRef}
        title="Was nicht ging"
        detached
        closesOnMove
        takesFocus={pinned}
      >
        <button type="button">Kopieren</button>
      </Popover>
      <button type="button" onClick={() => setOpen(false)}>
        Zu
      </button>
    </>
  );
}

describe("Popover", () => {
  it("opens as a dialog named by its heading, which takes focus", async () => {
    const user = userEvent.setup();
    render(<Why />);
    await user.click(screen.getByRole("button", { name: "Warum?" }));
    const popover = screen.getByRole("dialog", { name: "Woher das kommt" });
    expect(popover.id).toBe("why");
    expect(popover.className).toBe("popover");
    expect(popover.getAttribute("aria-modal")).toBeNull();
    expect(document.activeElement).toBe(
      within(popover).getByRole("heading", { name: "Woher das kommt" }),
    );
    expect(within(popover).getByText("Deine Rolle: Bearbeiter")).toBeTruthy();
  });

  it("names itself with an h3 by default and with the level it is given", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Why />);
    await user.click(screen.getByRole("button", { name: "Warum?" }));
    expect(screen.getByRole("heading", { name: "Woher das kommt", level: 3 })).toBeTruthy();
    unmount();
    render(<Level />);
    expect(screen.getByRole("heading", { name: "Oben", level: 2 })).toBeTruthy();
  });

  it("closes with Escape and gives focus back to its button", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Why onClose={onClose} />);
    const button = screen.getByRole("button", { name: "Warum?" });
    await user.click(button);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledWith(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("closes on a click outside and on Tab out of it, and stays open for a click inside", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Why onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Warum?" }));
    await user.click(screen.getByText("Deine Rolle: Bearbeiter"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Danach" }));
    expect(onClose).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Warum?" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Mehr" }));
    await user.tab();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on a second press of its button instead of opening again", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Why onClose={onClose} />);
    const button = screen.getByRole("button", { name: "Warum?" });
    await user.click(button);
    // The press moves focus out of the popover to the button before the click arrives.
    await user.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes when Tab goes back to its button and on from there", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Davor</button>
        <Why />
      </>,
    );
    const button = screen.getByRole("button", { name: "Warum?" });
    await user.click(button);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(button);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Davor" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lines up with its button's start or end, is wide on request, and may hide its heading", () => {
    let anchorAt = new DOMRect(100, 40, 80, 24);
    // Where a fixed box at 0, 0 is drawn: in the window's corner, or in a size container's.
    let corner = new DOMRect(0, 0, 200, 100);
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains("popover") ? corner : anchorAt;
      });
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200);
    const { unmount } = render(<Placed align="start" />);
    const popover = screen.getByRole("dialog", { name: "Filter: Status" });
    expect(popover.className).toBe("popover popover--wide");
    expect(popover.style.left).toBe("100px");
    const heading = screen.getByRole("heading", { name: "Filter: Status" });
    expect(heading.className).toBe("popover__title visually-hidden");
    expect(document.activeElement).toBe(heading);
    unmount();
    const end = render(<Placed align="end" />);
    // The end on the button's end would start at 180 - 200, past the window's edge: the start
    // on the button's start instead, so it stays under its button.
    expect(screen.getByRole("dialog").style.left).toBe("100px");
    end.unmount();
    anchorAt = new DOMRect(400, 40, 80, 24);
    const roomy = render(<Placed align="end" />);
    // With room on the left, the end on the button's end: 480 - 200.
    expect(screen.getByRole("dialog").style.left).toBe("280px");
    expect(screen.getByRole("dialog").style.top).toBe("68px");
    roomy.unmount();
    corner = new DOMRect(30, 50, 200, 100);
    render(<Placed align="end" />);
    expect(screen.getByRole("dialog").style.left).toBe("250px");
    expect(screen.getByRole("dialog").style.top).toBe("18px");
    rect.mockRestore();
    width.mockRestore();
  });

  it("stays open while a list of a control inside it is used", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<WithLists onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Hosts: No value" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "h1" }));
    await user.keyboard("{Escape}");
    // A list with a search takes the focus out of the popover on opening.
    await user.click(screen.getByRole("combobox", { name: "Region" }));
    await user.click(screen.getByRole("option", { name: "r2" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Hosts: h1" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Region" }).textContent).toContain("r2");
  });

  it("starts at the first control Tab reaches, or at the one marked for it", () => {
    const { unmount } = render(<Sheet />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Erster" }));
    unmount();
    render(<Sheet marked />);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Suche" }));
  });

  it("is a sheet on a phone, placed by the style sheet, and stands at its button elsewhere", () => {
    const wide = render(<Sheet />);
    expect(screen.getByRole("dialog").className).toBe("popover popover--sheet");
    expect(screen.getByRole("dialog").style.left).not.toBe("");
    wide.unmount();
    stubPhone();
    render(<Sheet />);
    expect(screen.getByRole("dialog").style.left).toBe("");
    expect(screen.getByRole("dialog").style.top).toBe("");
  });

  it("stays open while the focus or a press is in its button's frame, and closes beside it", () => {
    const onClose = vi.fn();
    render(<Framed onClose={onClose} />);
    screen.getByRole("button", { name: "Im Rahmen" }).focus();
    fireEvent.pointerDown(screen.getByText("Rahmen"));
    expect(onClose).not.toHaveBeenCalled();
    screen.getByRole("button", { name: "Daneben" }).focus();
    expect(onClose).toHaveBeenLastCalledWith(false);
  });
});

describe("Popover, detached", () => {
  it("is a sheet on a phone, placed by the style sheet, and beside its button elsewhere", () => {
    const wide = render(<DetachedSheet />);
    expect(screen.getByRole("dialog").className).toBe(
      "popover popover--large popover--detached popover--sheet",
    );
    expect(screen.getByRole("dialog").style.getPropertyValue("--popover-left")).not.toBe("");
    wide.unmount();
    stubPhone();
    render(<DetachedSheet />);
    expect(screen.getByRole("dialog").getAttribute("style")).toBeNull();
  });

  it("stands at the end of the page, with the focus on the control it is given", async () => {
    const user = userEvent.setup();
    render(<Detached />);
    await user.click(screen.getByRole("button", { name: "Zeitraum" }));
    const popover = screen.getByRole("dialog", { name: "Zeitraum" });
    expect(popover.className).toBe("popover popover--large popover--detached");
    expect(screen.getByTestId("place").contains(popover)).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Suche" }));
  });

  it("closes on Tab past either end and goes back to its button", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Detached onClose={onClose} />);
    const button = screen.getByRole("button", { name: "Zeitraum" });
    await user.click(button);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Anwenden" }));
    expect(onClose).not.toHaveBeenCalled();
    await user.tab();
    expect(onClose).toHaveBeenLastCalledWith(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
    await user.click(button);
    await user.tab({ shift: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("stays open when only the window's height changes, and closes when its width does", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Detached onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Zeitraum" }));
    fireEvent(window, new Event("resize"));
    fireEvent.scroll(document);
    expect(onClose).not.toHaveBeenCalled();
    const width = vi.spyOn(window, "innerWidth", "get").mockReturnValue(window.innerWidth + 100);
    fireEvent(window, new Event("resize"));
    expect(onClose).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    width.mockRestore();
  });
});

describe("Popover, with a second opener", () => {
  it("gives the focus back to the control it was opened from", async () => {
    const user = userEvent.setup();
    render(<TwoOpeners />);
    for (const name of ["Unten", "Oben"]) {
      const opener = screen.getByRole("button", { name });
      await user.click(opener);
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(opener);
      await user.click(opener);
      await user.click(screen.getByRole("button", { name: "Zeile" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(opener);
    }
  });

  it("goes to its button once that control is gone", async () => {
    const user = userEvent.setup();
    const leave = [
      () => user.keyboard("{Escape}"),
      () => user.click(screen.getByRole("button", { name: "Zeile" })),
    ];
    for (const close of leave) {
      const { unmount } = render(<TwoOpeners />);
      await user.click(screen.getByRole("button", { name: "Unten" }));
      await user.click(screen.getByRole("button", { name: "Weg damit" }));
      await close();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Oben" }));
      unmount();
    }
  });
});

describe("Popover, opened by hover", () => {
  it("leaves the focus where it is, also when it moves on elsewhere and when it closes", async () => {
    const user = userEvent.setup();
    render(<ByHover />);
    expect(document.activeElement).toBe(document.body);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Woanders" }));
    expect(screen.getByRole("dialog", { name: "Was nicht ging" })).toBeTruthy();
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(screen.getByRole("button", { name: "Zu" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("closes with Escape without taking the focus, and holds no shortcut back", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ByHover onClose={onClose} />);
    const elsewhere = screen.getByRole("textbox", { name: "Woanders" });
    elsewhere.focus();
    expect(openLayerCount()).toBe(0);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("takes the focus once its button is pressed, and gives it back with Escape", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ByHover onClose={onClose} />);
    const button = screen.getByRole("button", { name: "Problem" });
    await user.click(button);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Was nicht ging" }));
    expect(openLayerCount()).toBe(1);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenLastCalledWith(true);
    expect(document.activeElement).toBe(button);
  });

  it("closes when the page scrolls, not when its own content does", () => {
    const onClose = vi.fn();
    render(<ByHover onClose={onClose} />);
    fireEvent.scroll(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.scroll(document);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
