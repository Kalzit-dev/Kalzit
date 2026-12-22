import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n/i18n";
import { pickOption } from "../test/select";
import { Field } from "./Field";
import { PagedSelect, type PagedSelectProps } from "./PagedSelect";

const PEOPLE = [
  { id: "ada", label: "Ada" },
  { id: "ben", label: "Ben" },
];

function People(props: Partial<PagedSelectProps>) {
  return (
    <Field label="Person">
      <PagedSelect
        value="ada"
        onChange={() => undefined}
        options={PEOPLE}
        onRetry={() => undefined}
        hasMore={false}
        onMore={() => undefined}
        loadingMore={false}
        {...props}
      />
    </Field>
  );
}

describe("PagedSelect", () => {
  afterEach(() => setLanguage("en"));

  it("chooses from the loaded pages, with an empty first option for filters", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<People onChange={onChange} anyLabel="Anyone" />);
    const select = screen.getByRole("combobox", { name: "Person" });
    await pickOption(user, select, "Ben");
    expect(onChange).toHaveBeenLastCalledWith("ben");
    await pickOption(user, select, "Anyone");
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("loads the next page, once at a time", async () => {
    const onMore = vi.fn();
    const { rerender } = render(<People hasMore onMore={onMore} />);
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(onMore).toHaveBeenCalledTimes(1);
    rerender(<People hasMore onMore={onMore} loadingMore />);
    const more = screen.getByRole("button", { name: "Show more" });
    expect(more.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(more);
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("says that it loads, and why it could not, with a way to try again", async () => {
    const onRetry = vi.fn();
    const { rerender } = render(<People options={undefined} />);
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    rerender(
      <People options={undefined} error="The list could not be loaded." onRetry={onRetry} />,
    );
    expect(screen.getByRole("alert").textContent).toContain("The list could not be loaded.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("says that the list is empty, in German too", () => {
    const { unmount } = render(<People value="" options={[]} />);
    expect(screen.getByRole("combobox", { name: "Person" }).textContent).toContain("No entries");
    unmount();
    setLanguage("de");
    render(<People value="" options={[]} hasMore />);
    expect(screen.getByRole("combobox", { name: "Person" }).textContent).toContain(
      "Keine Einträge",
    );
    expect(screen.getByRole("button", { name: "Mehr anzeigen" })).toBeTruthy();
  });
});
