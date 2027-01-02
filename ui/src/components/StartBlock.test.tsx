import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n/i18n";
import { StartBlock } from "./StartBlock";

beforeEach(() => setLanguage("en"));

const block = () => screen.getByRole("region", { name: "Favorites" });

describe("StartBlock", () => {
  it("is a section named by its title, with a count and its content", () => {
    render(
      <StartBlock title="Favorites" count={3} headerEnd={<span>today</span>}>
        Content
      </StartBlock>,
    );
    expect(within(block()).getByRole("heading", { level: 2, name: "Favorites" })).toBeTruthy();
    expect(within(block()).getByText("3")).toBeTruthy();
    expect(within(block()).getByText("today")).toBeTruthy();
    expect(within(block()).getByText("Content")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    // Its height is its place's, whatever it holds (the glitch rule `pane-too-tall`).
    expect(block().hasAttribute("data-layout-fill")).toBe(true);
  });

  it("opens its menu, named after the block", async () => {
    const onSelect = vi.fn();
    render(
      <StartBlock title="Favorites" entries={[{ key: "size", label: "Change size", onSelect }]} />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Menu of “Favorites”" }));
    await user.click(await screen.findByRole("menuitem", { name: "Change size" }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("is busy while it loads, and shows none of its content", () => {
    render(
      <StartBlock title="Favorites" state={{ kind: "loading" }}>
        Content
      </StartBlock>,
    );
    expect(block().getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("Content")).toBeNull();
  });

  it("says how something gets into an empty block, with one link", () => {
    render(
      <StartBlock
        title="Favorites"
        state={{
          kind: "empty",
          text: "No favorites yet.",
          link: { label: "All dashboards", draw: (look) => <a href="/dashboards" {...look} /> },
        }}
      />,
    );
    expect(screen.getByText("No favorites yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "All dashboards" })).toBeTruthy();
  });

  it("tries again after an error, and gives the focus to its title once that worked", async () => {
    const onRetry = vi.fn();
    const error = { kind: "error", text: "The source did not answer.", onRetry } as const;
    const { rerender } = render(<StartBlock title="Favorites" state={error} />);
    expect(screen.getByText("The source did not answer.")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
    rerender(<StartBlock title="Favorites" state={{ ...error, retrying: true }} />);
    expect(screen.getByText("The source did not answer.")).toBeTruthy();
    rerender(<StartBlock title="Favorites">Content</StartBlock>);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Favorites" })),
    );
  });

  it("says that it is no longer available, and offers to take it away", async () => {
    const onRemove = vi.fn();
    const { rerender } = render(
      <StartBlock title="Favorites" state={{ kind: "missing", onRemove }} />,
    );
    expect(screen.getByText("This block is no longer available to you.")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Remove" }));
    expect(onRemove).toHaveBeenCalledOnce();
    rerender(<StartBlock title="Favorites">Content</StartBlock>);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Favorites" })),
    );
  });

  it("keeps its content without a connection, with the time it is from", () => {
    render(
      <StartBlock title="Favorites" state={{ kind: "offline", time: "10:42" }}>
        Content
      </StartBlock>,
    );
    expect(screen.getByText("Content")).toBeTruthy();
    expect(screen.getByText("As of 10:42 · no connection to the server")).toBeTruthy();
  });
});
