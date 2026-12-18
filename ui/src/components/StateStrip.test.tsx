import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StateStrip } from "./StateStrip";

describe("StateStrip", () => {
  it("draws each stretch at its place, in its tone, and says every one in words", () => {
    const { container } = render(
      <StateStrip
        from={0}
        to={100}
        segments={[
          { from: 0, to: 25, tone: "success", text: "OK bis 06:00" },
          { from: 25, to: 100, tone: "danger", text: "Feuert ab 06:00" },
        ]}
      />,
    );
    const parts = [...container.querySelectorAll("rect")];
    expect(parts.map((part) => part.getAttribute("data-tone"))).toEqual(["success", "danger"]);
    expect(parts.map((part) => part.getAttribute("x"))).toEqual(["0", "250"]);
    expect(parts.map((part) => part.getAttribute("width"))).toEqual(["250", "750"]);
    // The drawing is for the eye; screen readers get the words.
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".visually-hidden")?.textContent).toBe(
      "OK bis 06:00; Feuert ab 06:00",
    );
  });

  it("keeps a very short stretch visible", () => {
    const { container } = render(
      <StateStrip
        from={0}
        to={1_000_000}
        segments={[{ from: 10, to: 11, tone: "warning", text: "Ausstehend" }]}
      />,
    );
    expect(container.querySelector("rect")?.getAttribute("width")).toBe("1");
  });
});
