import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Dialog } from "../components/Dialog";
import { browserHistoryAt } from "../test/browserHistory";
import { useLeaveGuard } from "./useLeaveGuard";

let cleanup = () => {};
afterEach(() => cleanup());

/** A page with unsaved changes and a dialog open on it. */
function Dirty() {
  const [open, setOpen] = useState(true);
  const leave = useLeaveGuard(true, "Two changes would be lost.", {
    title: "Leave?",
    confirm: "Leave",
    cancel: "Stay",
  });
  return (
    <>
      {open ? (
        <Dialog title="Pick one" onClose={() => setOpen(false)}>
          Nothing typed
        </Dialog>
      ) : null}
      {leave.dialog}
    </>
  );
}

describe("the leave guard", () => {
  it("lets Back close a dialog of the page, and asks on the next press", async () => {
    const root = createRootRoute({ component: Outlet });
    const routes = [
      createRoute({ getParentRoute: () => root, path: "/list", component: () => "The list" }),
      createRoute({ getParentRoute: () => root, path: "/page", component: Dirty }),
    ];
    const { history, destroy } = browserHistoryAt("/list", "/page");
    cleanup = destroy;
    const router = createRouter({ routeTree: root.addChildren(routes), history });
    render(<RouterProvider router={router} />);
    await screen.findByRole("dialog", { name: "Pick one" });

    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pick one" })).toBeNull());
    expect(screen.queryByRole("dialog", { name: "Leave?" })).toBeNull();
    // The held press puts the browser back on the page (asynchronously); then press again.
    await waitFor(() => expect(window.location.pathname).toBe("/page"));
    await act(() => new Promise((done) => setTimeout(done, 50)));

    act(() => window.history.back());
    expect(await screen.findByRole("dialog", { name: "Leave?" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/page");
  });
});
