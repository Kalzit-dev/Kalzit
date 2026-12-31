import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import { Input } from "./Field";
import { FilterChip, FilterChipPart, FilterChips } from "./FilterChip";
import { Popover } from "./Popover";

const FILTERS = ["region", "team", "state"];

function Filters() {
  const [names, setNames] = useState(FILTERS);
  const [open, setOpen] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <FilterChips label="Filters" afterLast={addRef}>
        {names.map((name) => (
          <FilterChip
            key={name}
            removeLabel={`Remove ${name}`}
            onRemove={() => setNames(names.filter((other) => other !== name))}
            resting={name === "state"}
          >
            <FilterChipPart
              open={open === name}
              count="3 of 9"
              onClick={(event) => {
                anchor.current = event.currentTarget;
                setOpen(open === name ? null : name);
              }}
            >
              {name}
            </FilterChipPart>
          </FilterChip>
        ))}
      </FilterChips>
      <button type="button" ref={addRef}>
        Add filter
      </button>
      <Popover
        open={open !== null}
        onClose={() => setOpen(null)}
        anchorRef={anchor}
        title="Change the filter"
        align="start"
        hideTitle
        initialFocus={valueRef}
      >
        <Input ref={valueRef} aria-label="Value" />
      </Popover>
    </>
  );
}

const part = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const remove = (name: string) => screen.getByRole("button", { name: `Remove ${name}` });

describe("FilterChips", () => {
  it("opens a filter's popup from its chip and starts at the value", async () => {
    const user = userEvent.setup();
    render(<Filters />);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    const region = part("region");
    expect(region.getAttribute("aria-haspopup")).toBe("dialog");
    expect(region.getAttribute("aria-expanded")).toBe("false");
    await user.tab();
    expect(document.activeElement).toBe(region);
    await user.keyboard("{Enter}");
    expect(region.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Change the filter" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Value" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(region);
  });

  it("moves the focus to the next filter when one is removed, then to what adds one", async () => {
    const user = userEvent.setup();
    render(<Filters />);
    remove("team").focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(remove("state"));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(remove("region"));
    await user.keyboard(" ");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add filter" }));
  });
});
