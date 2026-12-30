import { render, screen, within } from "@testing-library/react";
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
