import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { stubPhone } from "../test/matchMedia";
import { Button } from "./Button";
import { ConfirmDialog, Dialog, type DialogSize, FormDialog } from "./Dialog";

/** The footer bar of the open dialog, if it draws one. */
function footerBar(): Element | null {
  return screen.getByRole("dialog", { name: "Details" }).querySelector(".dialog__footer");
}

describe("Dialog", () => {
  it("has one Close, in its title line", () => {
    render(
      <Dialog title="Details" onClose={() => {}}>
        <p>Text</p>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Details" });
    const closes = within(dialog).getAllByRole("button", { name: "Close" });
    expect(closes).toHaveLength(1);
    expect(closes[0]?.closest(".dialog__header")).not.toBeNull();
  });

  it("draws a footer bar only for real actions, never an empty one", () => {
    for (const footer of [undefined, null, false]) {
      const { unmount } = render(
        <Dialog title="Details" onClose={() => {}} footer={footer}>
          <p>Text</p>
        </Dialog>,
      );
      expect(footerBar(), `footer=${String(footer)}`).toBeNull();
      unmount();
    }
    render(
      <Dialog
        title="Details"
        onClose={() => {}}
        footer={<Button variant="primary">Install</Button>}
      >
        <p>Text</p>
      </Dialog>,
    );
    expect(footerBar()?.textContent).toBe("Install");
  });
});

describe("Dialog on a phone", () => {
  it("fills the screen, and tells the layout guard it does so on purpose", () => {
    stubPhone();
    render(
      <Dialog title="Details" onClose={() => {}}>
        <p>Text</p>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Details" });
    expect(dialog.hasAttribute("data-layout-fill")).toBe(true);
    expect(dialog.hasAttribute("data-fit")).toBe(false);
  });

  it("is a sheet as tall as its content with `fit`, which then claims no full screen", () => {
    stubPhone();
    render(
      <Dialog title="Details" onClose={() => {}} fit>
        <p>Text</p>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Details" });
    expect(dialog.hasAttribute("data-fit")).toBe(true);
    expect(dialog.hasAttribute("data-layout-fill")).toBe(false);
  });

  it("asks a ConfirmDialog's question in a sheet of its own height", () => {
    stubPhone();
    render(
      <ConfirmDialog title="Delete" confirmLabel="Delete" onConfirm={() => {}} onCancel={() => {}}>
        Gone for good.
      </ConfirmDialog>,
    );
    expect(screen.getByRole("dialog", { name: "Delete" }).hasAttribute("data-fit")).toBe(true);
  });

  it("has the `fit` sheet rules for every size, not only the small one", () => {
    const css = readFileSync(resolve(import.meta.dirname, "dialog.css"), "utf8");
    const sizes: DialogSize[] = ["small", "medium", "large"];
    for (const size of sizes) {
      expect(css, size).toContain(`.dialog.dialog--${size}[data-fit]`);
    }
  });
});

/** A form dialog with one field. */
function Form(props: {
  onSubmit: () => void;
  onClose?: () => void;
  busy?: boolean;
  error?: string;
  danger?: boolean;
}) {
  return (
    <FormDialog
      title="Ordner anlegen"
      submitLabel="Anlegen"
      onSubmit={props.onSubmit}
      onClose={props.onClose ?? (() => {})}
      busy={props.busy}
      error={props.error}
      danger={props.danger}
    >
      <label>
        Name
        <input name="name" />
      </label>
    </FormDialog>
  );
}

describe("FormDialog", () => {
  it("is one form: focus in the first field, Enter and the submit button submit", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} />);
    const dialog = screen.getByRole("dialog", { name: "Ordner anlegen" });
    const field = within(dialog).getByRole("textbox", { name: "Name" });
    expect(document.activeElement).toBe(field);
    await user.type(field, "Shop{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const submit = within(dialog).getByRole("button", { name: "Anlegen" });
    expect(submit.className).toContain("button--primary");
    expect(submit.closest(".dialog__footer")).not.toBeNull();
    await user.click(submit);
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("cancels without submitting, says a general error, and answers no submit while busy", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(<Form onSubmit={onSubmit} onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
    rerender(
      <Form onSubmit={onSubmit} onClose={onClose} busy error="Der Server antwortet nicht." />,
    );
    expect(screen.getByRole("alert").textContent).toContain("Der Server antwortet nicht.");
    await user.click(screen.getByRole("button", { name: "Anlegen" }));
    fireEvent.submit(screen.getByRole("textbox", { name: "Name" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("uses the danger button for a delete or discard", () => {
    render(<Form onSubmit={() => {}} danger />);
    expect(screen.getByRole("button", { name: "Anlegen" }).className).toContain("button--danger");
  });
});
