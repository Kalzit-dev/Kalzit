import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog, Dialog } from "./Dialog";
import { Popover } from "./Popover";

/** A page with a section of rows, each with a delete button that asks first. */
function Rows({
  remove,
  heading = true,
}: {
  /** When the row goes: in the same change that closes the dialog, or once the list is back. */
  remove: "at once" | "later";
  heading?: boolean;
}) {
  const [rows, setRows] = useState(["Nord", "Ost"]);
  const [asking, setAsking] = useState<string | null>(null);
  const drop = () => setRows((current) => current.filter((row) => row !== asking));
  return (
    <main tabIndex={-1}>
      <h1>Alarme</h1>
      <section aria-label="Stummschaltungen">
        {heading ? <h2>Stummschaltungen</h2> : null}
        <ul>
          {rows.map((row) => (
            <li key={row}>
              <button type="button" onClick={() => setAsking(row)}>
                {row} löschen
              </button>
            </li>
          ))}
        </ul>
      </section>
      {asking === null ? null : (
        <ConfirmDialog
          title="Löschen?"
          confirmLabel="Löschen"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            if (remove === "at once") {
              drop();
            } else {
              setTimeout(drop, 20);
            }
            setAsking(null);
          }}
        >
          Weg ist weg.
        </ConfirmDialog>
      )}
    </main>
  );
}

async function deleteNord() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Nord löschen" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Löschen" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Nord löschen" })).toBeNull());
  return user;
}

/** A button that is unavailable while its dialog is open. */
function Save() {
  const [open, setOpen] = useState(false);
  return (
    <main tabIndex={-1}>
      <h1>Umsatz</h1>
      <button type="button" disabled={open} onClick={() => setOpen(true)}>
        Speichern
      </button>
      {open ? (
        <Dialog title="Speichern" onClose={() => setOpen(false)}>
          <p>Text</p>
        </Dialog>
      ) : null}
    </main>
  );
}

/** A button whose answer, a moment after the dialog closed, makes it unavailable. */
function SaveOnce() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <main tabIndex={-1}>
      <h1>Umsatz</h1>
      <button type="button" disabled={saved} onClick={() => setOpen(true)}>
        Speichern
      </button>
      {open ? (
        <Dialog
          title="Speichern"
          onClose={() => {
            setOpen(false);
            setTimeout(() => setSaved(true), 20);
          }}
        >
          <p>Text</p>
        </Dialog>
      ) : null}
    </main>
  );
}

/** A button that opens a dialog first and does its work, busy meanwhile, once `ready`. */
function Run({ busy: given = false }: { busy?: boolean }) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <main tabIndex={-1}>
      <h1>Umsatz</h1>
      <button
        type="button"
        disabled={given || busy}
        onClick={() => {
          if (ready) {
            setBusy(true);
          } else {
            setOpen(true);
          }
        }}
      >
        Ausführen
      </button>
      {open ? (
        <Dialog
          title="Hinweis"
          onClose={() => {
            setOpen(false);
            setReady(true);
          }}
        >
          <p>Text</p>
        </Dialog>
      ) : null}
    </main>
  );
}

/** A dialog whose button is replaced by its result, or turns unavailable, while it stays open. */
function Create({ becomes }: { becomes: "gone" | "unavailable" }) {
  const [made, setMade] = useState(false);
  return (
    <Dialog title="Link erstellen" onClose={() => undefined}>
      {made && becomes === "gone" ? (
        <a href="/link">Zum Link</a>
      ) : (
        <button type="button" disabled={made} onClick={() => setMade(true)}>
          Erstellen
        </button>
      )}
    </Dialog>
  );
}

/** A dialog whose tabs give way to a select, or whose fields turn inert, while it stays open. */
function Share({ becomes }: { becomes: "hidden" | "inert" }) {
  const [changed, setChanged] = useState(false);
  return (
    <Dialog title="Teilen" onClose={() => undefined}>
      <div
        inert={changed && becomes === "inert"}
        style={{ visibility: changed && becomes === "hidden" ? "hidden" : "visible" }}
      >
        <button type="button" onClick={() => setChanged(true)}>
          Öffentlich
        </button>
      </div>
      {changed ? <a href="/hilfe">Hilfe</a> : null}
    </Dialog>
  );
}

/** A popover that a choice inside it closes. */
function Filter() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" onClick={() => setOpen(true)}>
        Status
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} title="Filter">
        <button type="button" onClick={() => setOpen(false)}>
          Übernehmen
        </button>
      </Popover>
    </>
  );
}

describe("focus after a dialog closes", () => {
  it("goes back to the button that opened it", async () => {
    const user = userEvent.setup();
    render(<Rows remove="at once" />);
    const opener = screen.getByRole("button", { name: "Nord löschen" });
    await user.click(opener);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(opener);
  });

  it("goes to the heading of the list when its row is deleted with the dialog", async () => {
    render(<Rows remove="at once" />);
    const user = await deleteNord();
    const heading = screen.getByRole("heading", { name: "Stummschaltungen" });
    expect(document.activeElement).toBe(heading);
    // Tab goes on from there, and the heading keeps nothing of it.
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ost löschen" }));
    expect(heading.hasAttribute("tabindex")).toBe(false);
  });

  it("goes there too when the list comes back without the row a moment later", async () => {
    render(<Rows remove="later" />);
    await deleteNord();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Stummschaltungen" }),
      ),
    );
  });

  it("goes to the page's heading when the list has none", async () => {
    render(<Rows remove="at once" heading={false} />);
    await deleteNord();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Alarme" }));
  });

  it("goes back to a button that was unavailable until the dialog closed", async () => {
    const user = userEvent.setup();
    render(<Save />);
    await user.click(screen.getByRole("button", { name: "Speichern" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Speichern" }));
  });

  it("leaves a button that turns unavailable after the answer for the page's heading", async () => {
    const user = userEvent.setup();
    render(<SaveOnce />);
    await user.click(screen.getByRole("button", { name: "Speichern" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Umsatz" })),
    );
  });

  it("does not pull back a focus the person moved on", async () => {
    render(<Rows remove="later" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Nord löschen" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Löschen" }));
    const other = screen.getByRole("button", { name: "Ost löschen" });
    other.focus();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Nord löschen" })).toBeNull());
    expect(document.activeElement).toBe(other);
  });
});

describe("focus in a dialog that stays open", () => {
  for (const becomes of ["gone", "unavailable"] as const) {
    it(`stays in the dialog when the button that had it is ${becomes}`, async () => {
      const user = userEvent.setup();
      render(<Create becomes={becomes} />);
      await user.click(screen.getByRole("button", { name: "Erstellen" }));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")));
    });
  }

  for (const becomes of ["hidden", "inert"] as const) {
    it(`stays in the dialog when the part around the button turns ${becomes}`, async () => {
      const user = userEvent.setup();
      render(<Share becomes={becomes} />);
      await user.click(screen.getByRole("button", { name: "Öffentlich" }));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")));
    });
  }
});

describe("the end of the watch after a dialog closed", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("leaves the focus on a button that turns busy when it is pressed again", async () => {
    const user = userEvent.setup();
    render(<Run />);
    const button = screen.getByRole("button", { name: "Ausführen" });
    await user.click(button);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(document.activeElement).toBe(button);
    await user.keyboard("{Enter}");
    expect(button).toHaveProperty("disabled", true);
    await act(async () => {});
    expect(document.activeElement).toBe(button);
  });

  it("ends by itself, so a much later change does not move the focus", async () => {
    vi.useFakeTimers();
    const { rerender } = render(<Run />);
    const button = screen.getByRole("button", { name: "Ausführen" });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => {});
    expect(document.activeElement).toBe(button);
    await act(async () => vi.advanceTimersByTime(6000));
    rerender(<Run busy />);
    await act(async () => {});
    expect(document.activeElement).toBe(button);
  });
});

describe("focus after a popover closes", () => {
  it("does not scroll the page to its button when a press outside closes it", async () => {
    const user = userEvent.setup();
    render(<Filter />);
    const button = screen.getByRole("button", { name: "Status" });
    await user.click(button);
    const focus = vi.spyOn(button, "focus");
    fireEvent.pointerDown(document.body);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(focus).toHaveBeenCalled();
    for (const [options] of focus.mock.calls) {
      expect(options).toEqual({ preventScroll: true });
    }
  });

  it("goes back to its button when a choice inside closes it", async () => {
    const user = userEvent.setup();
    render(<Filter />);
    await user.click(screen.getByRole("button", { name: "Status" }));
    await user.click(screen.getByRole("button", { name: "Übernehmen" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Status" }));
  });
});
