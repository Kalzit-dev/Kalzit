import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { Drawer } from "./Drawer";
import { Page, PageActions } from "./Page";

/** Counts how often it was built, to see whether the page starts anew. */
function Draft({ onBuild }: { onBuild: () => void }) {
  useState(onBuild);
  return <p>Text</p>;
}

/** A reading page with a drawer that can be pinned beside the text. */
function Chat({ onBuild }: { onBuild: () => void }) {
  const [open, setOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  return (
    <Page
      title="Ask"
      width="reading"
      aside={
        <Drawer
          title="History"
          open={open}
          docked={docked}
          onDock={() => {
            setDocked(!docked);
            setOpen(docked);
          }}
          dockLabel={docked ? "Unpin" : "Pin"}
          onClose={(from) => {
            setOpen(false);
            if (from === "column") {
              setDocked(false);
            }
          }}
        >
          Chats
        </Drawer>
      }
    >
      <button type="button" onClick={() => setOpen(true)}>
        Show
      </button>
      <Draft onBuild={onBuild} />
    </Page>
  );
}

/** The part of the window that can be seen, as a phone's keyboard shrinks it. */
class FakeViewport extends EventTarget {
  height = 700;
  offsetTop = 0;
  scale = 1;
}

describe("Page", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the content and the full width as they were, without a frame", () => {
    const { container, rerender } = render(<Page title="Reports">Text</Page>);
    expect(container.firstElementChild?.className).toBe("page");
    rerender(
      <Page title="Reports" width="full">
        Text
      </Page>,
    );
    expect(container.firstElementChild?.className).toBe("page page--full");
  });

  it("is one column to read with a footer after the text and its actions in the header", () => {
    const { container } = render(
      <Page title="Ask" width="reading" footer={<input aria-label="Question" />}>
        <PageActions>
          <button type="button">History</button>
        </PageActions>
        <p>Text</p>
      </Page>,
    );
    const page = container.querySelector(".page--reading");
    const text = page?.querySelector(".page-frame__text");
    expect(text?.contains(screen.getByText("Text"))).toBe(true);
    expect(text?.lastElementChild?.className).toBe("page__footer");
    expect(text?.lastElementChild?.contains(screen.getByRole("textbox"))).toBe(true);
    expect(screen.getByRole("button", { name: "History" }).closest(".page__top")).not.toBeNull();
    expect(container.querySelector(".page-frame__aside")).toBeNull();
  });

  it("takes columns on both sides and lets them go without starting the text anew", () => {
    const onBuild = vi.fn();
    const page = (sides: boolean) => (
      <Page
        title="Ask"
        width="reading"
        start={sides ? <p>History</p> : undefined}
        aside={sides ? <p>Sources</p> : undefined}
      >
        <Draft onBuild={onBuild} />
      </Page>
    );
    const { container, rerender } = render(page(false));
    rerender(page(true));
    const places = [...(container.querySelector(".page-frame")?.children ?? [])];
    expect(places.map((place) => place.className)).toEqual([
      "page-frame__start",
      "page-frame__text",
      "page-frame__aside",
    ]);
    expect(places[0]?.textContent).toBe("History");
    rerender(page(false));
    expect(screen.queryByText("History")).toBeNull();
    expect(screen.queryByText("Sources")).toBeNull();
    expect(onBuild).toHaveBeenCalledTimes(1);
  });

  it("pins a drawer beside the text: one drawer, the focus stays on its pin", async () => {
    const user = userEvent.setup();
    const onBuild = vi.fn();
    const { container } = render(<Chat onBuild={onBuild} />);
    const aside = container.querySelector(".page-frame__aside");
    // Closed or floating it leaves the column empty, which takes no room then.
    expect(aside?.childNodes).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(aside?.childNodes).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Pin" }));
    expect(aside?.contains(screen.getByRole("complementary", { name: "History" }))).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Unpin" }));
    await user.keyboard("{Enter}");
    expect(aside?.childNodes).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pin" }));
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show" }));
    expect(onBuild).toHaveBeenCalledTimes(1);
  });

  it("lifts the footer above a phone's keyboard, but not because the page is zoomed", () => {
    const viewport = new FakeViewport();
    vi.stubGlobal("visualViewport", viewport);
    vi.stubGlobal("innerHeight", 700);
    const { container } = render(
      <Page title="Ask" width="reading" footer="Write">
        Text
      </Page>,
    );
    const footer = container.querySelector<HTMLElement>(".page__footer");
    const inset = () => footer?.style.getPropertyValue("--keyboard-inset");
    expect(inset()).toBe("0px");
    const seen = (height: number, offsetTop: number, scale: number) =>
      act(() => {
        Object.assign(viewport, { height, offsetTop, scale });
        viewport.dispatchEvent(new Event("resize"));
      });
    seen(400, 20, 1);
    expect(inset()).toBe("280px");
    seen(350, 0, 2);
    expect(inset()).toBe("0px");
  });

  it("shows its heading and lead, with the actions beside them", () => {
    render(
      <Page title="Dashboards" lead="All of them.">
        <PageActions>
          <Button>New</Button>
        </PageActions>
        <p>Content</p>
      </Page>,
    );
    const heading = screen.getByRole("heading", { name: "Dashboards", level: 1 });
    expect(heading.classList.contains("visually-hidden")).toBe(false);
    expect(heading.closest(".page__top")).not.toBeNull();
    expect(screen.getByText("All of them.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New" }).closest(".page__actions")).not.toBeNull();
  });

  it("keeps one heading for screen readers when its name stands elsewhere", () => {
    const { container } = render(
      <Page title="Explore" titleHidden width="full">
        <p>Content</p>
      </Page>,
    );
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Explore"]);
    expect(headings[0]?.className).toBe("visually-hidden");
    expect(container.querySelector(".page__header")).toBeNull();
    // Nothing in the row, so it takes no room (components.css).
    expect(container.querySelector(".page__top--bare .page-header__slot")?.childNodes).toHaveLength(
      0,
    );
  });

  it("still has a place for actions without a visible heading", () => {
    render(
      <Page title="Explore" titleHidden>
        <PageActions>
          <Button>New</Button>
        </PageActions>
      </Page>,
    );
    expect(screen.getByRole("button", { name: "New" }).closest(".page__top--bare")).not.toBeNull();
  });
});
