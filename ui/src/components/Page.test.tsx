import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
    expect(page?.lastElementChild?.className).toBe("page__footer");
    expect(page?.lastElementChild?.contains(screen.getByRole("textbox"))).toBe(true);
    expect(screen.getByRole("button", { name: "History" }).closest(".page__top")).not.toBeNull();
    expect(container.querySelector(".page-frame__aside")).toBeNull();
  });

  it("takes an aside and lets it go without starting the text anew", () => {
    const onBuild = vi.fn();
    const page = (aside: boolean) => (
      <Page title="Ask" width="reading" aside={aside ? <p>History</p> : undefined}>
        <Draft onBuild={onBuild} />
      </Page>
    );
    const { rerender } = render(page(false));
    rerender(page(true));
    expect(screen.getByText("History").closest(".page-frame__aside")).not.toBeNull();
    rerender(page(false));
    expect(screen.queryByText("History")).toBeNull();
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
});
