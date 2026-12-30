import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FileValuesCard } from "./FileValuesCard";

describe("FileValuesCard", () => {
  it("shows values as text with the name to look for, and 'not set' as a value", () => {
    render(
      <FileValuesCard
        values={[
          {
            id: "server.http_addr",
            label: "Address",
            help: "Where the server listens.",
            value: "0.0.0.0:3000",
            mono: true,
            source: "KALZIT_SERVER_HTTP_ADDR",
          },
          {
            id: "server.public_url",
            label: "Public URL",
            value: null,
            source: "server.public_url",
          },
        ]}
      />,
    );
    const card = within(screen.getByRole("region", { name: "Set in the file" }));
    expect(card.getAllByRole("term").map((term) => term.textContent)).toEqual([
      "Address",
      "Public URL",
    ]);
    const parts = (id: string) =>
      [...(document.getElementById(id)?.children ?? [])].map((part) => part.textContent);
    expect(parts("server.http_addr")).toEqual([
      "Address",
      "0.0.0.0:3000",
      "Where the server listens.",
      "KALZIT_SERVER_HTTP_ADDR",
    ]);
    expect(parts("server.public_url")).toEqual(["Public URL", "not set", "server.public_url"]);
    // Nothing to operate: one sentence says for all of them where they are changed.
    expect(card.queryByRole("textbox")).toBeNull();
    expect(card.queryByRole("button")).toBeNull();
    expect(card.getByText(/can only be changed in kalzit.toml/)).toBeTruthy();
  });

  it("takes the focus of a search that leads to a value", () => {
    render(
      <FileValuesCard
        values={[{ id: "a.b", label: "A", value: "1", source: "a.b", found: true }]}
      />,
    );
    const row = document.getElementById("a.b");
    row?.focus();
    expect(document.activeElement).toBe(row);
    expect(row?.className).toContain("file-values__row--found");
  });

  it("marks a value that nobody set as the default", () => {
    const value = { id: "a.b", label: "A", source: "a.b", isDefault: true };
    const { rerender } = render(<FileValuesCard values={[{ ...value, value: "/srv/plugins" }]} />);
    const shown = () => document.querySelector(".file-values__value")?.textContent;
    expect(shown()).toBe("/srv/plugins default");
    // "Not set" says as much by itself.
    rerender(<FileValuesCard values={[{ ...value, value: null }]} />);
    expect(shown()).toBe("not set");
  });

  it("draws nothing without values", () => {
    const { container } = render(<FileValuesCard values={[]} />);
    expect(container.childElementCount).toBe(0);
  });
});
