import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Button } from "./Button";
import { EditorFrame } from "./EditorFrame";

const part = (container: HTMLElement, name: string) =>
  container.querySelector(`.editor-frame__${name}`);

describe("EditorFrame", () => {
  it("is only the text while there is nothing else to show", () => {
    const { container } = render(
      <EditorFrame>
        <textarea aria-label="Query" />
      </EditorFrame>,
    );
    expect(part(container, "text")?.contains(screen.getByRole("textbox"))).toBe(true);
    for (const name of ["head", "assist", "fields", "error", "foot"]) {
      expect(part(container, name), name).toBeNull();
    }
  });

  it("puts what gives way first in the foot and can draw the status as its icon", () => {
    const { container } = render(
      <EditorFrame lead={<Button>Last hour</Button>} status="Read-only" statusIcon="lock" />,
    );
    expect(part(container, "lead")?.textContent).toBe("Last hour");
    expect(screen.getByTitle("Read-only").querySelector("svg")).not.toBeNull();
    expect(screen.getByText("Read-only").className).toBe("visually-hidden");
  });

  it("goes from the head to the assist, the text, the fields and the foot by Tab", async () => {
    const user = userEvent.setup();
    render(
      <EditorFrame
        head={<Button>Pattern</Button>}
        headEnd={<Button>Draft</Button>}
        assist={<input aria-label="Request" />}
        fields={<input aria-label="Limit" />}
        foot={<Button>Macros</Button>}
        status="Read-only"
        help="Ctrl+Enter runs the query."
        helpLabel="Editor help"
        helpId="help"
      >
        <textarea aria-label="Query" aria-describedby="help" />
      </EditorFrame>,
    );
    const order: (string | null)[] = [];
    for (let i = 0; i < 7; i++) {
      await user.tab();
      const at = document.activeElement;
      order.push(at?.getAttribute("aria-label") ?? at?.textContent ?? null);
    }
    expect(order).toEqual([
      "Pattern",
      "Draft",
      "Request",
      "Query",
      "Limit",
      "Macros",
      "Editor help",
    ]);
    expect(screen.getByText("Read-only")).toBeTruthy();
  });

  it("describes the field by the help without opening it; a press shows it, Escape closes it", async () => {
    const user = userEvent.setup();
    render(
      <EditorFrame help="Ctrl+Enter runs the query." helpLabel="Editor help" helpId="help">
        <textarea aria-label="Query" aria-describedby="help" />
      </EditorFrame>,
    );
    expect(document.getElementById("help")?.textContent).toBe("Ctrl+Enter runs the query.");
    const button = screen.getByRole("button", { name: "Editor help" });
    expect(button.getAttribute("aria-describedby")).toBe("help");
    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Escape}");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  it("shows an error in the frame, under the id the field points at", () => {
    render(
      <EditorFrame error="Not valid JSON." errorId="error">
        <textarea aria-label="Query" aria-invalid aria-describedby="error" />
      </EditorFrame>,
    );
    expect(document.getElementById("error")?.textContent).toBe("Not valid JSON.");
  });
});
