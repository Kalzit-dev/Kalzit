import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BackLink } from "./BackLink";
import { Page } from "./Page";

/** The list and its trash, whose address lies below the list's. */
function renderTrash() {
  const root = createRootRoute({ component: Outlet });
  const list = createRoute({
    getParentRoute: () => root,
    path: "/things",
    component: () => <Outlet />,
  });
  const trash = createRoute({
    getParentRoute: () => list,
    path: "/trash",
    component: () => (
      <Page title="Trash" back={<BackLink link={{ to: "/things" }}>Back to things</BackLink>}>
        <p>Empty</p>
      </Page>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([list.addChildren([trash])]),
    history: createMemoryHistory({ initialEntries: ["/things/trash"] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

describe("BackLink", () => {
  it("stands over the page's title and is never marked as the current page", async () => {
    renderTrash();
    const link = await screen.findByRole("link", { name: "Back to things" });
    const heading = screen.getByRole("heading", { level: 1, name: "Trash" });
    expect(link.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(link.getAttribute("aria-current")).toBeNull();
    expect(link.className).toBe("back-link");
  });

  it("leads back with the keyboard", async () => {
    const router = renderTrash();
    await screen.findByRole("link", { name: "Back to things" });
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe("Back to things");
    await userEvent.keyboard("{Enter}");
    expect(router.state.location.pathname).toBe("/things");
  });
});
