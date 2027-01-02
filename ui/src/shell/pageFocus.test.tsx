import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeServer } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";

/** Where the focus is after a change of page (review point 1086-7). */
describe("the focus after a change of page", () => {
  async function openDashboards() {
    installFakeServer({ signedIn: true });
    const opened = renderApp("/dashboards");
    await screen.findByRole("heading", { level: 1, name: "Dashboards" });
    return opened;
  }
  const link = () =>
    within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", {
      name: "Data sources",
    });

  it("is in the main area when what had it left with the page", async () => {
    const { location } = await openDashboards();
    const inPage = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(".shell__content :is(input, button)");
      if (found === null) throw new Error("nothing to focus in the page");
      return found;
    });
    inPage.focus();
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    const input = within(palette).getByRole("combobox");
    fireEvent.change(input, { target: { value: "Data sources" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(location().pathname).toBe("/data-sources"));
    await screen.findByRole("heading", { level: 1, name: "Data sources" });
    await waitFor(() => expect(document.activeElement?.id).toBe("main"));
  });

  it("stays on the link of the sidebar that opened the page", async () => {
    const { user, location } = await openDashboards();
    await user.click(link());
    await waitFor(() => expect(location().pathname).toBe("/data-sources"));
    await screen.findByRole("heading", { level: 1, name: "Data sources" });
    expect(document.activeElement).toBe(link());
  });
});
