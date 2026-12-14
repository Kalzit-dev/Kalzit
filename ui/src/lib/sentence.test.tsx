import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fill, fillText } from "./sentence";

describe("a sentence with parts set apart", () => {
  it("fills the placeholders in the language's own order and sets the chosen ones in bold", () => {
    const { container } = render(
      <p>
        {fill("{when} geht {what} an {who}.", { when: "Montags", what: "„Umsatz“", who: "5" }, [
          "what",
          "who",
        ])}
      </p>,
    );
    expect(container.textContent).toBe("Montags geht „Umsatz“ an 5.");
    expect([...container.querySelectorAll("strong")].map((node) => node.textContent)).toEqual([
      "„Umsatz“",
      "5",
    ]);
  });

  it("leaves a placeholder without a value as it is", () => {
    expect(fillText("{a} und {b}", { a: "eins" })).toBe("eins und {b}");
    const { container } = render(<p>{fill("{a} und {b}", { a: "eins" })}</p>);
    expect(container.textContent).toBe("eins und {b}");
  });
});
