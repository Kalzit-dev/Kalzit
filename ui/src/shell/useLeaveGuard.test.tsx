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
import { browserHistoryAt, historyMoves } from "../test/browserHistory";
import { useLeaveGuard } from "./useLeaveGuard";

let cleanup = () => {};
afterEach(() => cleanup());

/** A page with unsaved changes; `kept` is whether the tab keeps them. */
function Editor({ kept }: { kept: boolean }) {
  const leave = useLeaveGuard(true, "Lost.", undefined, undefined, undefined, () => kept);
  return leave.dialog;
}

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

    // Away, and back to the page once the dialog has answered.
    await act(() => historyMoves(2, () => window.history.back()));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pick one" })).toBeNull());
    expect(screen.queryByRole("dialog", { name: "Leave?" })).toBeNull();
    expect(window.location.pathname).toBe("/page");

    act(() => window.history.back());
    expect(await screen.findByRole("dialog", { name: "Leave?" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/page");
  });

  it.each([
    { kept: true, search: { expired: true }, asks: false },
    { kept: false, search: { expired: true }, asks: true },
    { kept: true, search: {}, asks: true },
  ])("on the way to the sign-in page: kept $kept, $search asks $asks", async (given) => {
    const root = createRootRoute({ component: Outlet });
    const routes = [
      createRoute({ getParentRoute: () => root, path: "/login", component: () => "Sign in" }),
      createRoute({
        getParentRoute: () => root,
        path: "/page",
        component: () => <Editor kept={given.kept} />,
      }),
    ];
    const { history, destroy } = browserHistoryAt("/page");
    cleanup = destroy;
    const router = createRouter({ routeTree: root.addChildren(routes), history });
    render(<RouterProvider router={router} />);
    await waitFor(() => expect(router.state.status).toBe("idle"));
    act(() => void router.navigate({ to: "/login", search: given.search }));
    if (given.asks) {
      expect(await screen.findByRole("dialog")).toBeTruthy();
      expect(router.state.location.pathname).toBe("/page");
    } else {
      expect(await screen.findByText("Sign in")).toBeTruthy();
    }
  });
});
