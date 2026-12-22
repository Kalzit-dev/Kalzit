import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FileButton } from "./FileButton";
import { FileDrop } from "./FileDrop";

const json = (name = "a.json") => new File(["{}"], name, { type: "application/json" });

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
  it("opens the picker from its button and passes the chosen file on, the same one twice", async () => {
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
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFile.mock.calls).toEqual([[file], [file]]);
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
  });

  it("takes the first dropped file and shows that it is over the target", () => {
    const onFile = vi.fn();
    const { container } = render(<FileDrop accept=".json" onFile={onFile} label="Drop a file" />);
    const box = container.querySelector(".file-drop") as HTMLElement;
    fireEvent.dragOver(box);
    expect(box.hasAttribute("data-over")).toBe(true);
    // Onto a part inside: still over it; out of it: no longer.
    leaveTo(box, screen.getByText("Drop a file"));
    expect(box.hasAttribute("data-over")).toBe(true);
    leaveTo(box, document.body);
    expect(box.hasAttribute("data-over")).toBe(false);
    const first = json("one.json");
    fireEvent.drop(box, { dataTransfer: { files: [first, json("two.json")] } });
    expect(onFile.mock.calls).toEqual([[first]]);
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
    const box = container.querySelector(".file-drop") as HTMLElement;
    fireEvent.dragOver(box);
    expect(box.hasAttribute("data-over")).toBe(false);
    const drop = createEvent.drop(box, { dataTransfer: { files: [json()] } });
    fireEvent(box, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(onFile).not.toHaveBeenCalled();
  });
});
