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

async function trail(crumbs: readonly Crumb[], label?: string): Promise<HTMLElement> {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <Breadcrumbs crumbs={crumbs} label={label} /> }),
    history: createMemoryHistory({ initialEntries: ["/query"] }),
  });
  render(<RouterProvider router={router} />);
  return screen.findByRole("navigation");
}

const PLACE: readonly Crumb[] = [
  { label: "Explore", link: { to: "/" } },
  { label: "Operations", link: { to: "/" } },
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

  it("keeps a level in the middle that is cut last, on one line without a mark too", async () => {
    const nav = await trail([
      { label: "Explore", link: { to: "/" } },
      { label: "Saved", link: { to: "/" }, keep: true },
      { label: "Operations", link: { to: "/" } },
      { label: "Inlet per hall" },
    ]);
    expect(nav.className).toBe("breadcrumbs breadcrumbs--marked");
    const kept = [...nav.querySelectorAll(".breadcrumbs__item--keep")];
    expect(kept.map((item) => item.textContent)).toEqual(["Saved"]);
  });

  it("stays as it was without a mark", async () => {
    const nav = await trail([...PLACE, { label: "Inlet per hall" }]);
    expect(nav.className).toBe("breadcrumbs");
    expect(nav.querySelector(".breadcrumbs__mark")).toBeNull();
    expect(nav.getAttribute("aria-label")).toBe("Breadcrumbs");
  });

  it("takes a name of its own as a second trail of a page", async () => {
    const nav = await trail([...PLACE, { label: "Inlet per hall" }], "Place of the copy");
    expect(nav.getAttribute("aria-label")).toBe("Place of the copy");
  });
});
