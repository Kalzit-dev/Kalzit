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
    // The control stands in its place already and cannot be opened yet.
    const waiting = screen.getByRole<HTMLButtonElement>("combobox", { name: "Person" });
    expect(waiting.disabled).toBe(true);
    expect(waiting.getAttribute("aria-busy")).toBe("true");
    expect(waiting.querySelector(".select__label")?.textContent).toBe("Loading…");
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
    render(<People value="" options={[]} />);
    expect(screen.getByRole("combobox", { name: "Person" }).textContent).toContain(
      "Keine Einträge",
    );
  });

  it("does not call a list empty while there is more to load", () => {
    render(<People value="" options={[]} hasMore />);
    const text = screen.getByRole("combobox", { name: "Person" }).textContent;
    expect(text).toContain("Choose…");
    expect(text).not.toContain("No entries");
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
  });

  it("never shows another option for a value that is not in the loaded pages", () => {
    // What is seen; the control also holds every label unseen, for its width.
    const seen = () =>
      screen.getByRole("combobox", { name: "Person" }).querySelector(".select__label")?.textContent;
    const { rerender } = render(<People value="zoe" hasMore />);
    expect(seen()).toBe("Not loaded yet");
    rerender(<People value="zoe" />);
    expect(seen()).toBe("Not in the list");
    rerender(<People value="zoe" hasMore valueLabel="Zoe" />);
    expect(seen()).toBe("Zoe");
    rerender(<People value="" />);
    expect(seen()).toBe("Choose…");
  });

  it("says why the next page did not come, beside the list, and tries it again", async () => {
    const onMore = vi.fn();
    render(<People hasMore onMore={onMore} error="The server did not answer." />);
    const control = screen.getByRole("combobox", { name: "Person" });
    expect(control.querySelector(".select__label")?.textContent).toBe("Ada");
    expect(screen.getByRole("alert").textContent).toBe("The server did not answer.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("moves the focus to the list and says how much is there once the last page came", async () => {
    const { rerender } = render(<People options={PEOPLE.slice(0, 1)} hasMore />);
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    rerender(<People options={PEOPLE.slice(0, 1)} hasMore loadingMore />);
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    rerender(<People />);
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Person" }));
    expect(screen.getByRole("status").textContent).toBe("Entries loaded: 2");
  });

  it("carries its label in the frame above a list, where no field stands around it", async () => {
    const onChange = vi.fn();
    render(
      <PagedSelect
        label="Person"
        value="ada"
        onChange={onChange}
        options={PEOPLE}
        onRetry={() => undefined}
        hasMore
        onMore={() => undefined}
        loadingMore={false}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Person" });
    expect(select.closest(".labelled-select")).not.toBeNull();
    await pickOption(userEvent.setup(), select, "Ben");
    expect(onChange).toHaveBeenCalledWith("ben");
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
  });

  it("moves the focus to the list after the first page was tried again", async () => {
    const { rerender } = render(<People options={undefined} error="No answer." />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    rerender(<People options={undefined} />);
    rerender(<People />);
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Person" }));
  });

  it("moves the focus to the list from the dialog that caught it while it loaded", async () => {
    const inBox = (props: Partial<PagedSelectProps>) => (
      <div role="dialog" aria-label="Access" tabIndex={-1}>
        <People options={undefined} {...props} />
      </div>
    );
    const { rerender } = render(inBox({ error: "No answer." }));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    rerender(inBox({}));
    screen.getByRole("dialog").focus();
    rerender(inBox({ options: PEOPLE }));
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Person" }));
  });

  it("leaves the focus alone when the person went on in the meantime", async () => {
    const { rerender } = render(<People hasMore />);
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    (document.activeElement as HTMLElement).blur();
    rerender(<People hasMore loadingMore />);
    rerender(<People />);
    expect(document.activeElement).toBe(document.body);
  });
});
