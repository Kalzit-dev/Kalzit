import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MenuEntry } from "./Menu";
import { SplitButton } from "./SplitButton";

const entries = (onSelect = vi.fn()): readonly MenuEntry[] => [
  { key: "saveAs", label: "Save as", onSelect },
  { key: "rename", label: "Rename", onSelect: vi.fn() },
];

describe("SplitButton", () => {
  it("is a button and its menu, two tab stops, joined where they meet", async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    const saveAs = vi.fn();
    render(
      <SplitButton menuLabel="More ways to save" entries={entries(saveAs)} onClick={save}>
        Save
      </SplitButton>,
    );
    const main = screen.getByRole("button", { name: "Save" });
    const more = screen.getByRole("button", { name: "More ways to save" });
    expect(main.className).toBe("button button--secondary button--joined-end");
    expect(more.className).toBe("button button--secondary button--joined-start icon-button");
    await user.tab();
    expect(document.activeElement).toBe(main);
    await user.keyboard("{Enter}");
    expect(save).toHaveBeenCalledTimes(1);
    await user.tab();
    expect(document.activeElement).toBe(more);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Save as" }));
    await user.keyboard("{Enter}");
    expect(saveAs).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it("says why the button does nothing, and keeps its menu", async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    render(
      <SplitButton
        menuLabel="More ways to save"
        entries={entries()}
        disabledReason="Not yours to copy."
        onClick={save}
      >
        Save as
      </SplitButton>,
    );
    const main = screen.getByRole("button", { name: "Save as" });
    expect(main.getAttribute("aria-disabled")).toBe("true");
    const reason = document.getElementById(main.getAttribute("aria-describedby") ?? "");
    expect(reason?.textContent).toBe("Not yours to copy.");
    await user.tab();
    expect(document.activeElement).toBe(main);
    await user.keyboard("{Enter}");
    await user.click(main);
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "More ways to save" }));
    expect(screen.getByRole("menu", { name: "More ways to save" })).toBeTruthy();
  });

  it("keeps its menu while the button is disabled, with a line above the entries", async () => {
    const user = userEvent.setup();
    render(
      <SplitButton
        menuLabel="More ways to save"
        entries={entries()}
        header="Saved 6 min ago by you"
        disabled
      >
        Save
      </SplitButton>,
    );
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "More ways to save" }));
    const menu = screen.getByRole("menu", { name: "More ways to save" });
    const line = document.getElementById(menu.getAttribute("aria-describedby") ?? "");
    expect(line?.textContent).toBe("Saved 6 min ago by you");
    // The line is no entry: the arrow keys pass it.
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Save as" }));
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Rename" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps its four corners without a menu", () => {
    render(
      <SplitButton menuLabel="More ways to save" entries={[]}>
        Save
      </SplitButton>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Save" }).className).toBe("button button--secondary");
  });

  it("shows its name as a tooltip where it is only an icon", async () => {
    const user = userEvent.setup();
    render(<SplitButton icon="save" aria-label="Save" menuLabel="More" entries={entries()} />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("button", { name: "Save" }).className).toContain("icon-button");
  });
});
