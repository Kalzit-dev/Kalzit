import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Checkbox } from "./Checkbox";

function Keep() {
  const [on, setOn] = useState(false);
  return (
    <Checkbox
      label="Zeitraum behalten"
      checked={on}
      onChange={(event) => setOn(event.currentTarget.checked)}
    />
  );
}

describe("Checkbox", () => {
  it("is one native check box named by its label, which toggles it", async () => {
    const user = userEvent.setup();
    render(<Keep />);
    const box = screen.getByRole("checkbox", { name: "Zeitraum behalten" }) as HTMLInputElement;
    expect(box.className).toBe("checkbox__box");
    expect(box.closest("label")?.className).toBe("checkbox");
    await user.click(screen.getByText("Zeitraum behalten"));
    expect(box.checked).toBe(true);
  });

  it("reads its description with the box, outside its name", () => {
    render(
      <Checkbox
        label="Nur vertrauenswürdige"
        description="Plugins mit Signatur"
        aria-describedby="more"
        defaultChecked
      />,
    );
    const box = screen.getByRole("checkbox", { name: "Nur vertrauenswürdige" });
    const ids = box.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(ids[0]).toBe("more");
    expect(document.getElementById(ids[1] ?? "")?.textContent).toBe("Plugins mit Signatur");
    expect(box.closest(".checkbox-field")).not.toBeNull();
  });

  it("can be disabled, and does not change then", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(<Checkbox label="Archiv" disabled onChange={change} />);
    const box = screen.getByRole("checkbox", { name: "Archiv" }) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    await user.click(box);
    expect(change).not.toHaveBeenCalled();
  });

  it("shows a mixed state as the element's property, and hands its element to a ref", () => {
    const ref = createRef<HTMLInputElement>();
    const { rerender } = render(
      <Checkbox
        aria-label="Alle wählen"
        indeterminate
        checked={false}
        onChange={() => {}}
        ref={ref}
      />,
    );
    const box = screen.getByRole("checkbox", { name: "Alle wählen" }) as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    expect(ref.current).toBe(box);
    // Without a label it is the box alone, for a table cell.
    expect(box.parentElement?.tagName).not.toBe("LABEL");
    rerender(<Checkbox aria-label="Alle wählen" checked onChange={() => {}} ref={ref} />);
    expect(box.indeterminate).toBe(false);
  });

  it("hands a ref callback's cleanup back to React", () => {
    const cleanup = vi.fn();
    const seen = vi.fn();
    const { unmount } = render(
      <Checkbox
        label="Archiv"
        ref={(element) => {
          seen(element);
          return cleanup;
        }}
      />,
    );
    expect(seen).toHaveBeenCalledWith(screen.getByRole("checkbox", { name: "Archiv" }));
    unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(seen).not.toHaveBeenCalledWith(null);
  });

  it("keeps an id given to it, for a label elsewhere", () => {
    render(
      <>
        <span id="cell">Zeile 1</span>
        <Checkbox id="row-1" aria-labelledby="cell" />
      </>,
    );
    expect(screen.getByRole("checkbox", { name: "Zeile 1" }).id).toBe("row-1");
  });

  it("says an error under the box and reads it with the box", () => {
    render(<Checkbox label="Zustimmen" description="Für alle" error="Das fehlt noch" />);
    const box = screen.getByRole("checkbox", { name: "Zustimmen" });
    expect(box.getAttribute("aria-invalid")).toBe("true");
    const ids = (box.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "Das fehlt noch",
      "Für alle",
    ]);
  });

  it("announces its error only where it is asked for", () => {
    const { rerender } = render(<Checkbox label="Zustimmen" error="Fehlt" />);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<Checkbox label="Zustimmen" error="Fehlt" announceError />);
    const described = screen.getByRole("checkbox").getAttribute("aria-describedby");
    expect(screen.getByRole("alert").id).toBe(described);
  });

  it("marks a box without a label as wrong too", () => {
    render(<Checkbox aria-label="Zeile" error="Fehlt" />);
    const box = screen.getByRole("checkbox", { name: "Zeile" });
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(box.getAttribute("aria-describedby")).toBeNull();
  });
});
