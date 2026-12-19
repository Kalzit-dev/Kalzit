import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { loadAreas } from "../../i18n/i18n";
import type { Rule } from "./api";
import { RouteCell } from "./RuleRouting";

beforeAll(() => loadAreas("alerting"));

describe("the column Way of the rules list", () => {
  it("keeps a direct rule and its count of contact points on one line", () => {
    const rule = { routing: "direct", contactPointIds: ["cp1"] } as unknown as Rule;
    render(<RouteCell rule={rule} />);
    const cell = screen.getByText("1 contact point").parentElement as HTMLElement;
    expect(cell.classList).toContain("alert-way--direct");
    expect(cell.textContent).toBe("Direct 1 contact point");
  });
});
