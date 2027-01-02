import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "../styles/breakpoints";
import { Disclosure } from "./Disclosure";
import { Drawer } from "./Drawer";

function Details({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Details
      </button>
      <Drawer
        title="Shop-DB"
        open={open}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
      >
        <label>
          Name <input />
        </label>
        <button type="button">Testen</button>
      </Drawer>
    </>
  );
}

/** A window that is a phone or not, and may change. */
function stubWindow(phone: boolean) {
  let now = phone;
  const target = new EventTarget();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === PHONE_QUERY && now;
    },
    media: query,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  }));
  return (next: boolean) => {
    now = next;
    act(() => {
      target.dispatchEvent(new Event("change"));
    });
  };
}

/** A drawer that can be pinned beside the page. */
function History({ pinned = false }: { pinned?: boolean }) {
  const [open, setOpen] = useState(false);
  const [docked, setDocked] = useState(pinned);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Drawer
        title="History"
        open={open}
        docked={docked}
        onDock={() => {
          setDocked(!docked);
          setOpen(docked);
        }}
        dockLabel={docked ? "Unpin" : "Pin"}
        headerEnd={<button type="button">New</button>}
        onClose={(from) => {
          setOpen(false);
          if (from === "column") {
            setDocked(false);
          }
        }}
      >
        <button type="button">Chat 1</button>
      </Drawer>
    </>
  );
}

describe("Drawer", () => {
  it("opens as a modal dialog with one Close, focus in its body", async () => {
    const user = userEvent.setup();
    render(<Details />);
    await user.click(screen.getByRole("button", { name: "Details" }));
    const drawer = screen.getByRole("dialog", { name: "Shop-DB" });
    expect(drawer.getAttribute("aria-modal")).toBe("true");
    expect(drawer.className).toBe("drawer");
    const closes = within(drawer).getAllByRole("button", { name: "Close" });
    expect(closes).toHaveLength(1);
    expect(closes[0]?.closest(".drawer__header")).not.toBeNull();
    expect(document.activeElement).toBe(within(drawer).getByRole("textbox", { name: "Name" }));
  });

  it("keeps Tab inside and closes with Escape, focus back where it was", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Details onClose={onClose} />);
    const opener = screen.getByRole("button", { name: "Details" });
    await user.click(opener);
    const drawer = screen.getByRole("dialog", { name: "Shop-DB" });
    await user.tab();
    expect(document.activeElement).toBe(within(drawer).getByRole("button", { name: "Testen" }));
    await user.tab();
    expect(document.activeElement).toBe(within(drawer).getByRole("button", { name: "Close" }));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(within(drawer).getByRole("button", { name: "Testen" }));
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes with a click on the dimmed page", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Details onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Details" }));
    const scrim = document.querySelector(".drawer-scrim");
    expect(scrim?.getAttribute("aria-hidden")).toBe("true");
    if (scrim instanceof HTMLElement) {
      await user.click(scrim);
    }
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes with the browser's Back button instead of leaving the page", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Details onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Details" }));
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("counts a disclosure's summary as the last stop before Tab goes round", async () => {
    const user = userEvent.setup();
    render(
      <Drawer title="Shop-DB" onClose={() => {}}>
        <label>
          Name <input />
        </label>
        <Disclosure summary="Erweitert">
          <p>Zeitüberschreitung</p>
        </Disclosure>
      </Drawer>,
    );
    const drawer = screen.getByRole("dialog", { name: "Shop-DB" });
    expect(document.activeElement).toBe(within(drawer).getByRole("textbox", { name: "Name" }));
    await user.tab();
    expect(document.activeElement).toBe(within(drawer).getByText("Erweitert"));
    await user.tab();
    expect(document.activeElement).toBe(within(drawer).getByRole("button", { name: "Close" }));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(within(drawer).getByText("Erweitert"));
  });

  it("comes in from below as a sheet across the width when asked", () => {
    render(
      <Drawer title="Ergebnis" edge="bottom" className="result" onClose={() => {}}>
        <p>2 Serien</p>
      </Drawer>,
    );
    const drawer = screen.getByRole("dialog", { name: "Ergebnis" });
    expect(drawer.className).toBe("drawer drawer--bottom result");
    expect(within(drawer).getAllByRole("button", { name: "Close" })).toHaveLength(1);
  });

  it("leaves the upper part of the window free when low, only from the bottom", () => {
    const view = render(
      <Drawer title="Span" edge="bottom" low onClose={() => {}}>
        <p>600 ms</p>
      </Drawer>,
    );
    expect(screen.getByRole("dialog").className).toBe("drawer drawer--bottom drawer--low");
    view.rerender(
      <Drawer title="Span" low onClose={() => {}}>
        <p>600 ms</p>
      </Drawer>,
    );
    expect(screen.getByRole("dialog").className).toBe("drawer");
  });

  it("is a column in its place while docked: not modal, open on Escape, focus left alone", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const drawer = (docked: boolean) => (
      <>
        <input aria-label="Question" />
        <Drawer title="History" open={false} docked={docked} onClose={onClose} footer="All chats">
          <button type="button">Chat 1</button>
        </Drawer>
      </>
    );
    const { container, rerender } = render(drawer(true));
    const column = screen.getByRole("complementary", { name: "History" });
    expect(container.contains(column)).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.querySelector(".drawer-scrim")).toBeNull();
    expect(document.activeElement).toBe(document.body);
    expect(within(column).getByText("All chats").className).toBe("drawer__footer");
    const question = screen.getByRole("textbox");
    await user.click(question);
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await user.click(within(column).getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith("column");
    question.focus();
    rerender(drawer(false));
    expect(document.activeElement).toBe(question);
  });

  it("docks and floats again with its pin, which keeps the focus", async () => {
    const user = userEvent.setup();
    render(<History />);
    const opener = screen.getByRole("button", { name: "Open" });
    await user.click(opener);
    const names = within(screen.getByRole("dialog"))
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent);
    expect(names).toEqual(["New", "Pin", "Close", "Chat 1"]);
    await user.click(screen.getByRole("button", { name: "Pin" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Unpin" }));
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "History" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pin" }));
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(opener);
  });

  it("covers nothing by itself on a phone: docked, it is modal only once it is opened", async () => {
    const user = userEvent.setup();
    const setPhone = stubWindow(true);
    render(<History pinned />);
    expect(screen.queryByText("Chat 1")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "History" }).className).toBe("drawer");
    expect(screen.queryByRole("button", { name: "Unpin" })).toBeNull();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    // Closing it on a phone did not unpin it.
    setPhone(false);
    expect(screen.getByRole("complementary", { name: "History" })).toBeTruthy();
  });

  it("closes a docked column with its X, and says that it was the column", async () => {
    const user = userEvent.setup();
    render(<History pinned />);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Chat 1")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "History" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pin" })).toBeTruthy();
  });

  it("stays closed in a window that got narrow until open goes from false to true", () => {
    const setPhone = stubWindow(false);
    const onClose = vi.fn();
    const drawer = (open: boolean) => (
      <Drawer title="History" open={open} docked onClose={onClose}>
        Text
      </Drawer>
    );
    const { rerender } = render(drawer(true));
    setPhone(true);
    expect(screen.queryByText("Text")).toBeNull();
    // It asks the caller to clear the `open` that is left over.
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith("modal");
    rerender(drawer(false));
    expect(screen.queryByText("Text")).toBeNull();
    rerender(drawer(true));
    expect(screen.getByRole("dialog", { name: "History" })).toBeTruthy();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("opens again with its button after it was open on a phone and the window widened and narrowed", async () => {
    const user = userEvent.setup();
    const setPhone = stubWindow(true);
    render(<History pinned />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "History" })).toBeTruthy();
    setPhone(false);
    expect(screen.getByRole("complementary", { name: "History" })).toBeTruthy();
    setPhone(true);
    expect(screen.queryByText("Chat 1")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "History" })).toBeTruthy();
  });

  it("closes a docked column when the window narrows, and brings it back when it widens", async () => {
    const user = userEvent.setup();
    const setPhone = stubWindow(false);
    render(<History />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(screen.getByRole("button", { name: "Pin" }));
    expect(screen.getByRole("complementary", { name: "History" })).toBeTruthy();
    setPhone(true);
    expect(screen.queryByText("Chat 1")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    setPhone(false);
    expect(screen.getByRole("complementary", { name: "History" })).toBeTruthy();
  });
});
