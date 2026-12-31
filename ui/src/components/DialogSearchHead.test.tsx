import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DialogSearchField, DialogSearchHead } from "./DialogSearchHead";

function Harness({ onClose, onKey }: { onClose: () => void; onKey: (key: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <DialogSearchHead title="Shortcuts" titleId="t" closeLabel="Close" onClose={onClose}>
      <DialogSearchField
        label="Search shortcuts"
        value={value}
        onValueChange={setValue}
        onKeyDown={(event) => onKey(event.key)}
        count={value === "" ? undefined : "2 found"}
      />
    </DialogSearchHead>
  );
}

describe("DialogSearchHead", () => {
  it("shows the title with Close and a search field with a count only the eye gets", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onKey = vi.fn();
    render(<Harness onClose={onClose} onKey={onKey} />);
    expect(screen.getByRole("heading", { name: "Shortcuts" }).id).toBe("t");
    const field = screen.getByRole("searchbox", { name: "Search shortcuts" });
    expect(field.getAttribute("placeholder")).toBe("Search shortcuts");
    expect(screen.queryByText("2 found")).toBeNull();
    await user.type(field, "a");
    expect(screen.getByText("2 found").getAttribute("aria-hidden")).toBe("true");
    await user.keyboard("{ArrowDown}");
    expect(onKey).toHaveBeenLastCalledWith("ArrowDown");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
