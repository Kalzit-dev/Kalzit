import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { FloatingAction } from "./FloatingAction";

/** The action beside the field that takes the focus after it. */
function Action({
  label,
  visible = true,
  onClick = () => undefined,
}: {
  label: string;
  visible?: boolean;
  onClick?: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <>
      <FloatingAction
        icon="arrowDown"
        label={label}
        visible={visible}
        focusAfter={field}
        onClick={onClick}
      />
      <input ref={field} aria-label="Question" />
      <input aria-label="Other" />
    </>
  );
}

describe("FloatingAction", () => {
  it("is a named button while it shows, and may change its word", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const at = (label: string, visible = true) => (
      <Action label={label} visible={visible} onClick={onClick} />
    );
    const { rerender } = render(at("To the end"));
    const button = screen.getByRole("button", { name: "To the end" });
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(at("New answer"));
    expect(screen.getByRole("button", { name: "New answer" })).toBe(button);
    rerender(at("New answer", false));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("hands the focus on when it leaves with it, and leaves it alone otherwise", () => {
    const { rerender } = render(<Action label="To the end" />);
    screen.getByRole("button").focus();
    rerender(<Action label="To the end" visible={false} />);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Question" }));
    rerender(<Action label="To the end" />);
    const other = screen.getByRole("textbox", { name: "Other" });
    other.focus();
    rerender(<Action label="To the end" visible={false} />);
    expect(document.activeElement).toBe(other);
  });
});
