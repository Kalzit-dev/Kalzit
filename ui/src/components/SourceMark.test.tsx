import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KIND_FAMILIES } from "../lib/sourceKinds";
import { KIND_LOGOS, SourceMark } from "./SourceMark";

describe("SourceMark", () => {
  it("is decorative next to a name, and an image with a name where it stands alone", () => {
    const { container, rerender } = render(<SourceMark type="postgres" />);
    expect(container.querySelector(".kind-mark")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("img")).toBeNull();
    rerender(<SourceMark type="postgres" label="PostgreSQL" />);
    expect(screen.getByRole("img", { name: "PostgreSQL" }).className).toBe(
      "kind-mark kind-mark--logo",
    );
  });

  it("draws a mark for every shipped type: its logos, or the glyph of its family", () => {
    for (const type of Object.keys(KIND_FAMILIES)) {
      const { container, unmount } = render(<SourceMark type={type} size="small" />);
      const mark = container.querySelector(".kind-mark--small");
      const logos = [...container.querySelectorAll(".kind-logo")].map((logo) =>
        logo.getAttribute("data-logo"),
      );
      expect(logos, type).toEqual(KIND_LOGOS[type] ?? []);
      expect(mark?.getAttribute("data-family"), type).toBe(
        logos.length > 0 ? null : KIND_FAMILIES[type],
      );
      expect(container.querySelectorAll(".icon"), type).toHaveLength(logos.length > 0 ? 0 : 1);
      unmount();
    }
  });

  it("shows a plugin's letters, and its glyph while the name is not known", () => {
    const { container, rerender } = render(
      <SourceMark type="com.example.hana" name="SAP HANA" size="small" />,
    );
    expect(container.textContent).toBe("SH");
    rerender(<SourceMark type="com.example.hana" label="SAP HANA" />);
    expect(screen.getByRole("img", { name: "SAP HANA" }).textContent).toBe("SH");
    rerender(<SourceMark type="com.example.hana" />);
    expect(container.textContent).toBe("");
    expect(container.querySelector(".kind-mark")?.getAttribute("data-family")).toBe("plugin");
  });
});
