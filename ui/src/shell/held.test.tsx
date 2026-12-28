import { act, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeServer, TEST_USER } from "../test/fakeServer";
import { holdBack } from "../test/holdBack";
import { renderApp } from "../test/renderApp";

const owner = {
  signedIn: true,
  user: { ...TEST_USER, orgs: [{ id: "o1", name: "Org", role: "owner" }] },
};

describe("parts of a page below one that still loads", () => {
  it("show once the part above them has its height, not before", async () => {
    installFakeServer(owner);
    const stars = holdBack(/\/stars(\?|$)/);
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "Favorites" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Recently opened" })).toBeNull();
    stars.answer();
    expect(await screen.findByRole("heading", { name: "Recently opened" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Hints" })).toBeTruthy();
  });

  it.each([
    {
      path: "/reports/new",
      above: /\/reports\/status(\?|$)/,
      below: { role: "button", name: "Create report" },
    },
    {
      path: "/admin/server/network",
      above: /\/admin\/settings(\?|$)/,
      below: { role: "link", name: "Open outbound connections" },
    },
    {
      path: "/admin/server/audit",
      above: /\/admin\/orgs(\?|$)/,
      below: { role: "button", name: "Export…" },
    },
  ])("of $path come with what stands above them", async ({ path, above, below }) => {
    installFakeServer(owner);
    const first = holdBack(above);
    renderApp(path);
    // The shell itself waits for the reports' status first, but not for long (primeShell.ts).
    await screen.findByRole("heading", { level: 1 }, { timeout: 5_000 });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole(below.role, { name: below.name })).toBeNull();
    first.answer();
    expect(await screen.findByRole(below.role, { name: below.name })).toBeTruthy();
  });

  it("are not held back by a part that fails", async () => {
    installFakeServer(owner);
    const stars = holdBack(/\/stars(\?|$)/);
    renderApp("/");
    await screen.findByRole("heading", { name: "Favorites" });
    stars.answer(500);
    expect(await screen.findByRole("heading", { name: "Recently opened" })).toBeTruthy();
  });

  it("keep the place of a list to choose from while it loads", async () => {
    installFakeServer(owner);
    const members = holdBack(/\/members\?/);
    renderApp("/admin/org/audit");
    const filters = await screen.findByRole("search", { name: "Filter the audit log" });
    const person = within(filters).getByLabelText("Person") as HTMLButtonElement;
    expect(person.disabled).toBe(true);
    members.answer();
    expect(await within(filters).findByText("Anyone")).toBeTruthy();
  });
});
