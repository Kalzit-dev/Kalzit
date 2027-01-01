import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { Field } from "./Field";
import { FileButton } from "./FileButton";
import { FileDrop } from "./FileDrop";

const json = (name = "a.json") => new File(["{}"], name, { type: "application/json" });

/**
 * Watches what is written to the input's value: only an emptied one reports the same file again,
 * which jsdom's events do not show.
 */
function watchValue(input: HTMLInputElement) {
  const written = vi.fn();
  Object.defineProperty(input, "value", {
    configurable: true,
    get: () => "C:\\fakepath\\a.json",
    set: written,
  });
  return written;
}

const inputOf = (container: HTMLElement): HTMLInputElement => {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) {
    throw new Error("no file input");
  }
  return input;
};

/** The pointer leaves for another element; jsdom has no drag event that carries it. */
function leaveTo(box: HTMLElement, target: Node) {
  const leave = createEvent.dragLeave(box);
  Object.defineProperty(leave, "relatedTarget", { value: target });
  fireEvent(box, leave);
}

describe("FileButton", () => {
  it("opens the picker from its button and passes the chosen file on, then empties the input", async () => {
    const onFile = vi.fn();
    const { container } = render(
      <FileButton accept=".json" onFile={onFile}>
        Choose file
      </FileButton>,
    );
    const input = inputOf(container);
    expect(input.hidden).toBe(true);
    expect(input.accept).toBe(".json");
    const open = vi.spyOn(input, "click").mockImplementation(() => undefined);
    await userEvent.click(screen.getByRole("button", { name: "Choose file" }));
    expect(open).toHaveBeenCalledTimes(1);
    const file = json();
    const written = watchValue(input);
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFile.mock.calls).toEqual([[file]]);
    expect(written.mock.calls).toEqual([[""]]);
  });

  it("opens nothing while it is busy or not allowed", async () => {
    const { container, rerender } = render(
      <FileButton accept=".json" onFile={vi.fn()} loading>
        Choose file
      </FileButton>,
    );
    const open = vi.spyOn(inputOf(container), "click").mockImplementation(() => undefined);
    await userEvent.click(screen.getByRole("button"));
    rerender(
      <FileButton accept=".json" onFile={vi.fn()} aria-disabled>
        Choose file
      </FileButton>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(open).not.toHaveBeenCalled();
  });
});

describe("FileDrop", () => {
  it("is a file input named by its label and hint, reached with Tab", async () => {
    const onFile = vi.fn();
    render(<FileDrop accept=".json" onFile={onFile} label="Drop a file" hint="Up to 5 MB" />);
    const input = screen.getByLabelText<HTMLInputElement>(/Drop a file.*Up to 5 MB/);
    await userEvent.tab();
    expect(document.activeElement).toBe(input);
    const file = json();
    await userEvent.upload(input, file);
    expect(onFile).toHaveBeenCalledWith(file);
    const written = watchValue(input);
    fireEvent.change(input, { target: { files: [file] } });
    expect(written.mock.calls).toEqual([[""]]);
  });

  it("takes a dropped file and shows that it is over the target", () => {
    const onFile = vi.fn();
    const { container } = render(<FileDrop accept=".json" onFile={onFile} label="Drop a file" />);
    const box = container.querySelector(".file-drop__box") as HTMLElement;
    fireEvent.dragOver(box);
    expect(box.hasAttribute("data-over")).toBe(true);
    // Onto a part inside: still over it; out of it: no longer.
    leaveTo(box, screen.getByText("Drop a file"));
    expect(box.hasAttribute("data-over")).toBe(true);
    leaveTo(box, document.body);
    expect(box.hasAttribute("data-over")).toBe(false);
    const file = json();
    fireEvent.drop(box, { dataTransfer: { files: [file] } });
    expect(onFile.mock.calls).toEqual([[file]]);
  });

  it("refuses several files with a word, until one is dropped", () => {
    const onFile = vi.fn();
    const { container } = render(<FileDrop accept=".json" onFile={onFile} label="Drop a file" />);
    const box = container.querySelector(".file-drop__box") as HTMLElement;
    fireEvent.drop(box, { dataTransfer: { files: [json("one.json"), json("two.json")] } });
    expect(onFile).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("One file at a time, please.");
    fireEvent.drop(box, { dataTransfer: { files: [json("one.json")] } });
    expect(onFile).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ties a refusal to the input, which can take the focus", () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <FileDrop accept=".json" onFile={vi.fn()} label="Drop a file" error="Too large" ref={ref} />,
    );
    const input = screen.getByLabelText("Drop a file");
    expect(ref.current).toBe(input);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const described = input.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe("Too large");
  });

  it("takes the id, the hint and the error of a surrounding field", () => {
    render(
      <Field label="Logo" id="logo" error="Too wide">
        <FileDrop accept=".png" onFile={vi.fn()} label="Drop a file" />
      </Field>,
    );
    const input = document.getElementById("logo");
    expect(input?.getAttribute("type")).toBe("file");
    expect(input?.getAttribute("aria-invalid")).toBe("true");
    expect(input?.getAttribute("aria-describedby")).toBe("logo-error");
  });

  it("keeps the focus while it is busy, and takes nothing", async () => {
    const onFile = vi.fn();
    const props = { accept: ".json", onFile, label: "Drop a file" };
    const { container, rerender } = render(<FileDrop {...props} />);
    const input = inputOf(container);
    await userEvent.tab();
    expect(container.querySelector(".icon--busy")).toBeNull();
    rerender(<FileDrop {...props} busy />);
    expect(container.querySelector(".icon--busy")).not.toBeNull();
    expect(document.activeElement).toBe(input);
    expect(input.disabled).toBe(false);
    expect(input.getAttribute("aria-disabled")).toBe("true");
    // The click that would open the picker is stopped.
    expect(fireEvent.click(input)).toBe(false);
    fireEvent.change(input, { target: { files: [json()] } });
    expect(onFile).not.toHaveBeenCalled();
  });

  it("keeps the page when a file is dropped beside it, while it is there", () => {
    const { unmount } = render(<FileDrop accept=".json" onFile={vi.fn()} label="Drop a file" />);
    const stray = () =>
      fireEvent.drop(document.body, { dataTransfer: { files: [json()], types: ["Files"] } });
    expect(stray()).toBe(false);
    unmount();
    expect(stray()).toBe(true);
  });

  it("shows the file in place of the label", () => {
    render(
      <FileDrop
        accept=".json"
        onFile={vi.fn()}
        label="Drop a file"
        file={{ name: "a.json", detail: "12 KB" }}
      />,
    );
    expect(screen.queryByText("Drop a file")).toBeNull();
    expect(screen.getByText("a.json")).toBeTruthy();
    expect(screen.getByText("12 KB")).toBeTruthy();
  });

  it("takes nothing while disabled, and keeps the page when a file is dropped", () => {
    const onFile = vi.fn();
    const { container } = render(
      <FileDrop accept=".json" onFile={onFile} label="Drop a file" disabled />,
    );
    expect(inputOf(container).disabled).toBe(true);
    const box = container.querySelector(".file-drop__box") as HTMLElement;
    fireEvent.dragOver(box);
    expect(box.hasAttribute("data-over")).toBe(false);
    const drop = createEvent.drop(box, { dataTransfer: { files: [json()] } });
    fireEvent(box, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(onFile).not.toHaveBeenCalled();
  });
});
