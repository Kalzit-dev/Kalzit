import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Breadcrumbs, type Crumb } from "./Breadcrumbs";
import { Tag } from "./Tag";

async function trail(crumbs: readonly Crumb[]): Promise<HTMLElement> {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <Breadcrumbs crumbs={crumbs} /> }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  return screen.findByRole("navigation");
}

const PLACE: readonly Crumb[] = [
  { label: "Explore", link: { href: "/explore" } },
  { label: "Operations", link: { href: "/explore/operations" } },
];

describe("Breadcrumbs", () => {
  it("shows a mark after the page's name, outside of what is marked as current", async () => {
    const nav = await trail([...PLACE, { label: "Inlet per hall", mark: <Tag>Changed</Tag> }]);
    const items = within(nav).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Explore",
      "Operations",
      "Inlet per hallChanged",
    ]);
    const current = nav.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("Inlet per hall");
    // The names are cut where the line is too long; the mark never is.
    expect(within(nav).getByText("Changed").closest(".truncate")).toBeNull();
    expect(nav.className).toBe("breadcrumbs breadcrumbs--marked");
  });

  it("stays as it was without a mark", async () => {
    const nav = await trail([...PLACE, { label: "Inlet per hall" }]);
    expect(nav.className).toBe("breadcrumbs");
    expect(nav.querySelector(".breadcrumbs__mark")).toBeNull();
  });
});
