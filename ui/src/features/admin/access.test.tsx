import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../api/auth";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { optionLabels, pickOption } from "../../test/select";
import { AccessDialog, type AccessResource } from "./access";
import { InviteDialog } from "./org/Invitations";
import { fakeAdmin } from "./test/fakeAdmin";
import { ALL_PERMISSIONS } from "./test/openAdmin";

/**
 * The dialog's Close button, in its title line. It is the only button of that name: the footer
 * repeats no Close.
 */
function titleClose(dialog: HTMLElement): HTMLElement {
  const buttons = within(dialog).getAllByRole("button", { name: "Close" });
  const only = buttons[0];
  if (only === undefined || buttons.length !== 1) {
    throw new Error(`expected one Close, in the title line, found ${buttons.length}`);
  }
  return only;
}

/**
 * The dialog as another area uses it: a page with a button that opens it. The page sits under a
 * route with the id "_app" that provides the signed-in user, as the app's sign-in guard does.
 */
function Harness({ resource }: { resource: AccessResource }) {
  const [open, setOpen] = useState(false);
  const [inviting, setInviting] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Access…
      </button>
      {/* Another dialog with a team picker, sharing the query cache as in the app. */}
      <button type="button" onClick={() => setInviting(true)}>
        Invite…
      </button>
      <AccessDialog open={open} onClose={() => setOpen(false)} resource={resource} />
      {inviting ? (
        <InviteDialog orgId="o1" onClose={() => setInviting(false)} onCreated={() => undefined} />
      ) : null}
    </>
  );
}

function renderHarness(permissions: string[], resource: AccessResource, managesResources = true) {
  const me: Me = {
    ...TEST_USER,
    isServerAdmin: false,
    orgs: [{ id: "o1", name: "Analytical Engines", role: "tester" }],
  };
  const server = installFakeServer({
    signedIn: true,
    user: me,
    rolePermissions: { tester: permissions },
  });
  const admin = fakeAdmin(server);
  admin.callerPermissions = new Set(permissions);
  admin.managesResources = managesResources;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({ component: Outlet });
  const app = createRoute({
    getParentRoute: () => root,
    id: "_app",
    beforeLoad: () => ({ me }),
    component: Outlet,
  });
  const page = createRoute({
    getParentRoute: () => app,
    path: "/",
    component: () => <Harness resource={resource} />,
  });
  const router = createRouter({
    routeTree: root.addChildren([app.addChildren([page])]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { server, admin, user: userEvent.setup() };
}

const DASHBOARD: AccessResource = { type: "dashboard", id: "d1", name: "Revenue" };
const FOLDER: AccessResource = { type: "folder", id: "f1", name: "Finance" };

describe("access dialog", () => {
  it("lists the grants of a resource and returns focus when closed", async () => {
    const { user } = renderHarness(ALL_PERMISSIONS, DASHBOARD);
    const opener = await screen.findByRole("button", { name: "Access…" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Access to “Revenue”" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const list = await within(dialog).findByRole("list", { name: "Granted access" });
    expect(within(list).getByText("Analysts")).toBeTruthy();
    expect(within(list).getByText("Can edit")).toBeTruthy();
    await user.click(titleClose(dialog));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("gives a user access with a level, removes it with undo and keeps focus in the dialog", async () => {
    const { user, admin } = renderHarness(ALL_PERMISSIONS, DASHBOARD);
    await user.click(await screen.findByRole("button", { name: "Access…" }));
    const dialog = screen.getByRole("dialog");
    await pickOption(user, await within(dialog).findByLabelText("Give access to"), "user");
    await pickOption(user, await within(dialog).findByLabelText("User"), "u3");
    await pickOption(user, within(dialog).getByLabelText("Access"), "view");
    await user.click(within(dialog).getByRole("button", { name: "Give access" }));
    expect(
      await within(dialog).findByText("Alan Turing (alan@example.com) now has access."),
    ).toBeTruthy();
    expect(admin.grants.at(-1)).toMatchObject({
      subjectType: "user",
      subjectId: "u3",
      resourceType: "dashboard",
      resourceId: "d1",
      level: "view",
    });

    await user.click(within(dialog).getByRole("button", { name: "Remove access of Analysts" }));
    expect(await within(dialog).findByText("Access of Analysts was removed.")).toBeTruthy();
    expect(admin.grants.some((grant) => grant.subjectId === "t1")).toBe(false);
    // The removed row's button is gone; focus stays inside the dialog, on the list's heading.
    expect(document.activeElement).toBe(
      within(dialog).getByRole("heading", { name: "Granted access" }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Undo" }));
    expect(await within(dialog).findByText("Access of Analysts was restored.")).toBeTruthy();
    expect(admin.grants.some((grant) => grant.subjectId === "t1")).toBe(true);
  });

  it("changes the level when the subject already has access", async () => {
    const { user, admin } = renderHarness(ALL_PERMISSIONS, DASHBOARD);
    await user.click(await screen.findByRole("button", { name: "Access…" }));
    const dialog = screen.getByRole("dialog");
    await pickOption(user, await within(dialog).findByLabelText("Give access to"), "team");
    await pickOption(user, await within(dialog).findByLabelText("Team"), "t1");
    await pickOption(user, within(dialog).getByLabelText("Access"), "admin");
    await user.click(within(dialog).getByRole("button", { name: "Give access" }));
    const list = within(dialog).getByRole("list", { name: "Granted access" });
    expect(await within(list).findByText("Can manage")).toBeTruthy();
    expect(admin.grants.filter((grant) => grant.subjectId === "t1")).toHaveLength(1);
  });

  it("offers the teams after the invitation dialog loaded its team picker", async () => {
    // Both pickers read the same cached list; it once came as a plain answer from the invitation
    // dialog and as pages here, and the access dialog failed on the plain one.
    const { user } = renderHarness(ALL_PERMISSIONS, DASHBOARD);
    await user.click(await screen.findByRole("button", { name: "Invite…" }));
    const invite = screen.getByRole("dialog", { name: "Invite people" });
    const inviteTeam = await within(invite).findByRole("combobox", { name: "Team" });
    await waitFor(() => expect(optionLabels(inviteTeam)).toContain("Analysts"));
    await user.click(titleClose(invite));

    await user.click(screen.getByRole("button", { name: "Access…" }));
    const dialog = screen.getByRole("dialog", { name: "Access to “Revenue”" });
    await pickOption(user, await within(dialog).findByLabelText("Give access to"), "team");
    const team = await within(dialog).findByRole("combobox", { name: "Team" });
    expect(optionLabels(team)).toContain("Analysts");

    // And the other way round: the invitation dialog reads the pages the access dialog loaded.
    await user.click(titleClose(dialog));
    await user.click(screen.getByRole("button", { name: "Invite…" }));
    const again = screen.getByRole("dialog", { name: "Invite people" });
    const againTeam = await within(again).findByRole("combobox", { name: "Team" });
    expect(optionLabels(againTeam)).toEqual(["No team", "Analysts"]);
  });

  it("opens a folder's access after the invitation dialog, before any team is picked", async () => {
    // The crash reported on 0.8.8 from the dashboards page: the picker's query is off while the
    // dialog offers users, but its cached answer is still read, and only had to be the wrong shape.
    const { user } = renderHarness(ALL_PERMISSIONS, FOLDER);
    await user.click(await screen.findByRole("button", { name: "Invite…" }));
    const invite = screen.getByRole("dialog", { name: "Invite people" });
    const inviteTeam = await within(invite).findByRole("combobox", { name: "Team" });
    await waitFor(() => expect(optionLabels(inviteTeam)).toContain("Analysts"));
    await user.click(titleClose(invite));

    await user.click(screen.getByRole("button", { name: "Access…" }));
    const dialog = screen.getByRole("dialog", { name: "Access to “Finance”" });
    expect(await within(dialog).findByRole("button", { name: "Give access" })).toBeTruthy();
    await pickOption(user, within(dialog).getByLabelText("Give access to"), "team");
    expect(optionLabels(await within(dialog).findByRole("combobox", { name: "Team" }))).toContain(
      "Analysts",
    );
  });

  it("offers query instead of view for data sources", async () => {
    const { user } = renderHarness(ALL_PERMISSIONS, {
      type: "datasource",
      id: "ds1",
      name: "Sales",
    });
    await user.click(await screen.findByRole("button", { name: "Access…" }));
    const levels = await within(screen.getByRole("dialog")).findByLabelText("Access");
    expect(optionLabels(levels)).toEqual(["Can query", "Can edit", "Can manage"]);
  });

  it("says so when the server does not let the user see who has access", async () => {
    // Org-wide permissions say nothing here: the manage permission may come from a grant on the
    // resource, so the dialog follows the server's answer to the list.
    const { user, server } = renderHarness(ALL_PERMISSIONS, DASHBOARD, false);
    await user.click(await screen.findByRole("button", { name: "Access…" }));
    const dialog = screen.getByRole("dialog");
    expect(
      await within(dialog).findByText(
        "You cannot see who has access to this. Ask someone who manages its access.",
      ),
    ).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: /Remove access/ })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Give access" })).toBeNull();
    expect(server.calls.map((call) => call.path)).toContain(
      "/api/orgs/o1/grants?resourceType=dashboard&resourceId=d1",
    );
  });

  it("lets a member manage access through a grant, without the permission in their role", async () => {
    const { user } = renderHarness(["users:read", "teams:read"], DASHBOARD, true);
    await user.click(await screen.findByRole("button", { name: "Access…" }));
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByRole("button", { name: "Give access" })).toBeTruthy();
  });

  it("offers only the kinds of subjects the user may see", async () => {
    const { user } = renderHarness(["dashboards:share", "teams:read"], DASHBOARD);
    await user.click(await screen.findByRole("button", { name: "Access…" }));
    const to = await within(screen.getByRole("dialog")).findByLabelText("Give access to");
    expect(optionLabels(to)).toEqual(["Team"]);
  });

  it("maps a refused grant to a readable text", async () => {
    const { user, server } = renderHarness(ALL_PERMISSIONS, DASHBOARD);
    await user.click(await screen.findByRole("button", { name: "Access…" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("list", { name: "Granted access" });
    server.failNext("/api/orgs/o1/grants", 403, "forbidden", "POST");
    await user.click(await within(dialog).findByRole("button", { name: "Give access" }));
    expect(
      await within(dialog).findByText(
        "You can only give access up to what you may do on this yourself.",
      ),
    ).toBeTruthy();
  });

  it("closes the topmost layer first on Escape and keeps Tab inside", async () => {
    const { user } = renderHarness(ALL_PERMISSIONS, DASHBOARD);
    const opener = await screen.findByRole("button", { name: "Access…" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Access to “Revenue”" });
    const why = within(dialog).getByRole("button", {
      name: "Why do I have this permission? Give users and teams of this organization access to dashboards.",
    });
    await user.click(why);
    expect(screen.getByRole("dialog", { name: "Where this permission comes from" })).toBeTruthy();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Where this permission comes from" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Access to “Revenue”" })).toBeTruthy();
    expect(document.activeElement).toBe(why);

    // Tab from the last control wraps to the first one, the close button in the title line, and
    // Shift+Tab from there goes back to the last one.
    const close = titleClose(dialog);
    const controls = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.closest("[hidden], [inert]") === null);
    const last = controls.at(-1);
    if (last === undefined || last === close) {
      throw new Error("expected controls after the close button");
    }
    expect(controls[0]).toBe(close);
    last.focus();
    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(last);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
});
