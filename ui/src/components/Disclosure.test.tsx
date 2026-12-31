import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Disclosure, DisclosureButton, DisclosureSection } from "./Disclosure";

function Tls() {
  const [open, setOpen] = useState(false);
  return (
    <DisclosureSection title="TLS" summary="geprüft" open={open} onToggle={setOpen}>
      <input aria-label="Name" />
    </DisclosureSection>
  );
}

describe("Disclosure", () => {
  it("is the browser's own details: closed by default, opened by its summary", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <Disclosure summary="Erweiterte Optionen" onToggle={onToggle}>
        <p>Zeitüberschreitung</p>
      </Disclosure>,
    );
    const summary = screen.getByText("Erweiterte Optionen");
    expect(summary.tagName).toBe("SUMMARY");
    // No class: the shared rule for text disclosures draws its chevron.
    expect(summary.className).toBe("");
    const details = summary.closest("details");
    expect(details?.className).toBe("disclosure-block");
    expect(details?.open).toBe(false);
    // The content stays in the page, inside the details.
    expect(details?.contains(screen.getByText("Zeitüberschreitung"))).toBe(true);
    await user.click(summary);
    expect(details?.open).toBe(true);
    await vi.waitFor(() => expect(onToggle).toHaveBeenLastCalledWith(true));
  });

  it("can start open", () => {
    render(
      <Disclosure summary="Details" defaultOpen>
        <p>Text</p>
      </Disclosure>,
    );
    expect(screen.getByText("Details").closest("details")?.open).toBe(true);
  });
});

describe("Disclosure, a line", () => {
  const button = () => screen.getByRole("button");
  const body = () => document.getElementById(button().getAttribute("aria-controls") ?? "");

  it("is a button named by the whole sentence with its facts", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <Disclosure
        variant="line"
        summary="So wurde das beantwortet"
        meta="4 Schritte"
        warning="gekürzt"
        onToggle={onToggle}
      >
        <p>Schema gelesen</p>
      </Disclosure>,
    );
    const name = "So wurde das beantwortet 4 Schritte gekürzt";
    expect(screen.getByRole("button", { name })).toBe(button());
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(button().querySelector(".disclosure-line__warning")?.textContent).toBe("· gekürzt");
    await user.tab();
    await user.keyboard("{Enter}");
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(onToggle).toHaveBeenLastCalledWith(true);
    await user.keyboard(" ");
    expect(onToggle).toHaveBeenLastCalledWith(false);
  });

  it("keeps closed content for the browser's search, which opens it", () => {
    const onToggle = vi.fn();
    render(
      <Disclosure variant="line" summary="Details" onToggle={onToggle}>
        <p>rack_metrics</p>
      </Disclosure>,
    );
    expect(body()?.getAttribute("hidden")).toBe("until-found");
    expect(body()?.textContent).toBe("rack_metrics");
    fireEvent(body() as HTMLElement, new Event("beforematch"));
    expect(onToggle).toHaveBeenCalledWith(true);
    expect(body()?.hasAttribute("hidden")).toBe(false);
  });

  it("follows the caller when the caller holds it", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const line = (open: boolean) => (
      <Disclosure variant="line" summary="Details" open={open} onToggle={onToggle}>
        <p>Text</p>
      </Disclosure>
    );
    const { rerender } = render(line(false));
    await user.click(button());
    expect(onToggle).toHaveBeenCalledWith(true);
    expect(button().getAttribute("aria-expanded")).toBe("false");
    rerender(line(true));
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(body()?.hasAttribute("hidden")).toBe(false);
  });

  it("shows a turning mark instead of the chevron while it runs", () => {
    const line = (status: "running" | "done") => (
      <Disclosure variant="line" summary="Abfrage läuft" status={status}>
        <p>Text</p>
      </Disclosure>
    );
    const { container, rerender } = render(line("running"));
    expect(container.querySelector(".icon--busy")).not.toBeNull();
    expect(container.querySelector(".disclosure-line__chevron")).toBeNull();
    rerender(line("done"));
    expect(container.querySelector(".icon--busy")).toBeNull();
    expect(container.querySelector(".disclosure-line__chevron")).not.toBeNull();
  });
});

describe("DisclosureSection", () => {
  it("opens under its heading, keeps what was typed and shows the summary while closed", async () => {
    const user = userEvent.setup();
    render(<Tls />);
    const toggle = () =>
      within(screen.getByRole("heading", { level: 3 })).getByRole("button", { name: /^TLS/ });
    expect(toggle().textContent).toBe("TLS geprüft");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("textbox")).toBeNull();
    await user.click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(toggle().textContent).toBe("TLS");
    await user.type(screen.getByRole("textbox", { name: "Name" }), "abc");
    await user.click(toggle());
    await user.click(toggle());
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("abc");
    expect(document.getElementById(toggle().getAttribute("aria-controls") ?? "")).not.toBeNull();
  });
});

describe("DisclosureSection in a narrow pane", () => {
  it("draws the same head as a DisclosureButton: one chevron, turned by the button's state", () => {
    render(
      <>
        <DisclosureSection title="Layout" open onToggle={() => undefined}>
          Fields
        </DisclosureSection>
        <DisclosureButton title="Costs" open onToggle={() => undefined} />
      </>,
    );
    for (const name of ["Layout", "Costs"]) {
      const head = screen.getByRole("button", { name });
      expect(head.getAttribute("aria-expanded")).toBe("true");
      expect(head.querySelectorAll(":scope > .disclosure-button__chevron")).toHaveLength(1);
    }
  });

  it("is small, cuts its summary and takes the pane's own marks", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <DisclosureSection
        size="small"
        title="Layout"
        summary={
          <span className="truncate" title="8 x 6 at 0, 0">
            8 x 6 at 0, 0
          </span>
        }
        open={false}
        onToggle={onToggle}
        data-option=""
      >
        Fields
      </DisclosureSection>,
    );
    const part = screen.getByRole("region", { name: "Layout" });
    expect(part.className).toBe("disclosure-section disclosure-section--small");
    expect(part.hasAttribute("data-option")).toBe(true);
    await user.click(within(part).getByRole("button", { name: "Layout 8 x 6 at 0, 0" }));
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it("keeps its summary while open where that is asked for, and stands closer when dense", () => {
    const section = (summaryStays: boolean) => (
      <DisclosureSection
        size="dense"
        title="Layout"
        summary="8 x 6 at 0, 0"
        summaryStays={summaryStays}
        open
        onToggle={() => undefined}
      >
        Fields
      </DisclosureSection>
    );
    const { rerender } = render(section(true));
    expect(screen.getByText("8 x 6 at 0, 0")).toBeTruthy();
    expect(screen.getByText("Fields").closest("section")?.className).toBe(
      "disclosure-section disclosure-section--small disclosure-section--dense",
    );
    rerender(section(false));
    expect(screen.queryByText("8 x 6 at 0, 0")).toBeNull();
  });
});

function Row() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <DisclosureButton title="Costs" count={3} open={open} onToggle={setOpen} controls="grid" />
      <div id="grid" hidden={!open} />
    </>
  );
}

describe("DisclosureButton", () => {
  it("says whether its part is open, with a click, Enter and Space", async () => {
    const user = userEvent.setup();
    render(<Row />);
    const button = screen.getByRole("button", { name: "Costs 3" });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-controls")).toBe("grid");
    expect(screen.getByText("Costs").getAttribute("title")).toBe("Costs");
    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await user.keyboard("{Enter}");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard(" ");
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("takes the count with its word, the tint of its open menu, and the focus back", () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <DisclosureButton
        ref={ref}
        title="Costs"
        count="3 panels"
        open={false}
        menuOpen
        onToggle={() => undefined}
      />,
    );
    const shown = screen.getByRole("button", { name: "Costs 3 panels" });
    expect(shown).toBe(ref.current);
    expect(shown.className).toBe("disclosure-button disclosure-button--menu");
  });

  it("as a bar puts its chevron at the end and shows no tooltip", () => {
    render(
      <DisclosureButton
        look="bar"
        title="On this page"
        count="3 sections"
        open={false}
        onToggle={() => undefined}
      />,
    );
    const button = screen.getByRole("button", { name: "On this page 3 sections" });
    expect(button.className).toBe("disclosure-button disclosure-button--bar");
    expect(button.lastElementChild?.getAttribute("class")).toContain("disclosure-button__end");
    expect(screen.getByText("On this page").hasAttribute("title")).toBe(false);
  });
});
