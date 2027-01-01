import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FactList } from "./FactList";

describe("FactList", () => {
  it("pairs each term with its value, links included", () => {
    const { container } = render(
      <FactList
        items={[
          { term: "Source", value: "Site metrics" },
          { term: "Rows", value: 0 },
          { term: "Provider", value: <a href="/admin">Local model</a> },
        ]}
      />,
    );
    expect(container.querySelector("dl")?.className).toBe(
      "fact-list fact-list--aligned fact-list--small",
    );
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual([
      "Source",
      "Rows",
      "Provider",
    ]);
    expect(screen.getAllByRole("definition").map((value) => value.textContent)).toEqual([
      "Site metrics",
      "0",
      "Local model",
    ]);
    expect(screen.getByRole("link", { name: "Local model" })).toBeTruthy();
  });

  it("stacks and grows on request", () => {
    const { container } = render(
      <FactList columns="stacked" size="medium" items={[{ term: "Source", value: "A" }]} />,
    );
    expect(container.querySelector("dl")?.className).toBe(
      "fact-list fact-list--stacked fact-list--medium",
    );
  });
});
