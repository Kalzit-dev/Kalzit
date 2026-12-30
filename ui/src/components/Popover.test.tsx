import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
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
});
