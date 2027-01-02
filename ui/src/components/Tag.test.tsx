import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Tag } from "./Tag";

describe("Tag", () => {
  it("is a button, and no toggle, when it does something with its value", async () => {
    const onPress = vi.fn();
    render(
      <Tag icon="clock" title="Show this time" onPress={onPress}>
        13:04 – 14:04
      </Tag>,
    );
    const tag = screen.getByRole("button", { name: "13:04 – 14:04" });
    expect(tag.getAttribute("aria-pressed")).toBeNull();
    expect(tag.querySelector("svg")).toBeTruthy();
    await userEvent.setup().click(tag);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("is its text in a chip, read where it stands", () => {
    render(<Tag mono>region = eu</Tag>);
    const tag = screen.getByText("region = eu");
    expect(tag.className).toBe("tag tag--mono");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("removes itself with a named button, from the keyboard too", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(
      <Tag onRemove={onRemove} removeLabel="Filter team = shop entfernen">
        team = shop
      </Tag>,
    );
    const remove = screen.getByRole("button", { name: "Filter team = shop entfernen" });
    expect(remove.closest(".tag")?.textContent).toBe("team = shop");
    await user.click(remove);
    remove.focus();
    await user.keyboard("{Enter}");
    expect(onRemove).toHaveBeenCalledTimes(2);
  });

  it("is a toggle button when it can be chosen, pressed while chosen", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const { rerender } = render(
      <Tag selected={false} onToggle={onToggle}>
        Nur Fehler
      </Tag>,
    );
    const tag = screen.getByRole("button", { name: "Nur Fehler" });
    expect(tag.className).toBe("tag tag--selectable");
    expect(tag.getAttribute("aria-pressed")).toBe("false");
    await user.click(tag);
    expect(onToggle).toHaveBeenLastCalledWith(true);
    rerender(
      <Tag selected onToggle={onToggle}>
        Nur Fehler
      </Tag>,
    );
    expect(tag.getAttribute("aria-pressed")).toBe("true");
    tag.focus();
    await user.keyboard(" ");
    expect(onToggle).toHaveBeenLastCalledWith(false);
  });

  it("answers no press when it cannot be chosen now", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <Tag selected={false} onToggle={onToggle} disabled>
        Nur Fehler
      </Tag>,
    );
    const tag = screen.getByRole("button", { name: "Nur Fehler" });
    expect((tag as HTMLButtonElement).disabled).toBe(true);
    await user.click(tag);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("passes title, id, data and aria attributes to its button, keeping its own pressed state", () => {
    render(
      <Tag
        selected
        onToggle={() => undefined}
        id="only-errors"
        title="Nur Fehler zeigen"
        data-filter="errors"
        aria-describedby="filter-hint"
        aria-pressed={false}
      >
        Nur Fehler
      </Tag>,
    );
    const tag = screen.getByRole("button", { name: "Nur Fehler" });
    expect(tag.id).toBe("only-errors");
    expect(tag.getAttribute("title")).toBe("Nur Fehler zeigen");
    expect(tag.getAttribute("data-filter")).toBe("errors");
    expect(tag.getAttribute("aria-describedby")).toBe("filter-hint");
    expect(tag.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the focus on a remove button that is off for now, which removes nothing", async () => {
    const onRemove = vi.fn();
    const tag = (removeDisabled: boolean) => (
      <Tag
        onRemove={onRemove}
        removeLabel="Entfernen"
        removeTitle="Quelle entfernen"
        removeDisabled={removeDisabled}
      >
        Quelle
      </Tag>
    );
    const { rerender } = render(tag(false));
    await userEvent.tab();
    rerender(tag(true));
    const button = screen.getByRole("button", { name: "Entfernen" });
    expect(document.activeElement).toBe(button);
    expect(button.title).toBe("Quelle entfernen");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button);
    expect(onRemove).not.toHaveBeenCalled();
  });
});
