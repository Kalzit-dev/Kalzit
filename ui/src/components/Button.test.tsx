import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, buttonClass, LinkButton } from "./Button";

function Toggle({ disabled = false }: { disabled?: boolean }) {
  const [on, setOn] = useState(false);
  return (
    <Button pressed={on} disabled={disabled} onClick={() => setOn(!on)}>
      Live
    </Button>
  );
}

describe("buttonClass", () => {
  it("names the look: secondary and medium unless asked otherwise", () => {
    expect(buttonClass()).toBe("button button--secondary");
    expect(buttonClass({ variant: "primary", size: "small", block: true })).toBe(
      "button button--primary button--small button--block",
    );
    expect(buttonClass({ variant: "ghost-danger" })).toBe(
      "button button--ghost button--ghost-danger",
    );
    expect(buttonClass({ joinedEnd: true })).toBe("button button--secondary button--joined-end");
    expect(buttonClass({ joinedStart: true })).toBe(
      "button button--secondary button--joined-start",
    );
    expect(buttonClass({ variant: "link" })).toBe("link-button");
    expect(buttonClass({ variant: "link-muted" })).toBe("link-button link-button--muted");
    expect(buttonClass({ variant: "ghost", className: "page__action" })).toBe(
      "button button--ghost page__action",
    );
  });
});

describe("Button", () => {
  it("draws an entry of a list with its name and a quieter fact", () => {
    render(
      <Button variant="entry" aria-pressed detail="19 bis 349">
        weight
      </Button>,
    );
    const entry = screen.getByRole("button", { pressed: true });
    expect(entry.className).toBe("button button--entry");
    // It cuts a long name itself instead of holding its whole text to one line.
    expect(entry.hasAttribute("data-layout")).toBe(false);
    expect(entry.querySelector(".button__name")?.textContent).toBe("weight");
    expect(entry.querySelector(".button__detail")?.textContent).toBe("19 bis 349");
  });

  it("is a plain button by default, so it never submits a form by accident", () => {
    const submit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => submit(event.nativeEvent)}>
        <Button>Abbrechen</Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Abbrechen" });
    expect(button.getAttribute("type")).toBe("button");
    fireEvent.click(button);
    expect(submit).not.toHaveBeenCalled();
  });

  it("submits when asked to", () => {
    const submit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => submit(event.nativeEvent)}>
        <Button type="submit" variant="primary">
          Speichern
        </Button>
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("shows its icons around the text, hidden from assistive technology", () => {
    const { container } = render(
      <Button icon="plus" iconEnd="chevronDown">
        Neu
      </Button>,
    );
    const icons = container.querySelectorAll("svg.icon");
    expect(icons).toHaveLength(2);
    for (const icon of icons) {
      expect(icon.getAttribute("aria-hidden")).toBe("true");
    }
    expect(screen.getByRole("button").textContent).toBe("Neu");
  });

  it("while loading is busy, stays focusable and ignores clicks, a form's submit included", () => {
    const click = vi.fn();
    const submit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => submit(event.nativeEvent)}>
        <Button type="submit" loading onClick={click}>
          Speichern
        </Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Speichern" });
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(click).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    // The spinning refresh icon stands in for the leading icon.
    expect(button.querySelector('.icon[data-motion="spin"]')).not.toBeNull();
  });

  it("passes disabled and other attributes through", () => {
    render(
      <Button disabled aria-describedby="why" variant="danger">
        Löschen
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Löschen" });
    expect(button).toHaveProperty("disabled", true);
    expect(button.getAttribute("aria-describedby")).toBe("why");
    expect(button.className).toBe("button button--danger");
  });
});

describe("a button that is on or off", () => {
  it("says whether it is pressed, only when it can be, with one look for on", () => {
    const { rerender } = render(
      <Button variant="ghost" pressed={false}>
        Live
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Live" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.className).toBe("button button--ghost");
    rerender(
      <Button variant="ghost" pressed>
        Live
      </Button>,
    );
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.className).toBe("button button--ghost button--pressed");
    rerender(<Button variant="ghost">Live</Button>);
    expect(button.hasAttribute("aria-pressed")).toBe(false);
  });

  it("is switched with Enter and Space, not while disabled", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Toggle />);
    const button = screen.getByRole("button", { name: "Live" });
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard("{Enter}");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    await user.keyboard(" ");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    rerender(<Toggle disabled />);
    await user.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("carries a count after its text, as part of its name", () => {
    render(
      <Button pressed detail="2" icon="rows">
        Schritte
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Schritte 2", pressed: true })).toBeTruthy();
  });
});

describe("LinkButton", () => {
  it("is a link in a button's look", () => {
    render(
      <LinkButton href="/api/export" variant="secondary" size="small" download>
        Exportieren
      </LinkButton>,
    );
    const link = screen.getByRole("link", { name: "Exportieren" });
    expect(link.getAttribute("href")).toBe("/api/export");
    expect(link.hasAttribute("download")).toBe(true);
    expect(link.className).toBe("button button--secondary button--small");
  });
});
