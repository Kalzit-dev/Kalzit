import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { openAdmin } from "../admin/test/openAdmin";

/** The forms with one Save: page, how the form is opened, its name and the field typed into. */
const FORMS = [
  {
    path: "/admin/server/email",
    open: ["button", "Set up mail server"],
    form: "Mail server",
    field: "User",
  },
  {
    path: "/admin/server/network",
    open: null,
    form: "Automatic certificates (ACME)",
    field: "Names",
  },
  {
    path: "/admin/server/map",
    open: ["switch", "Map images"],
    form: "Map image source",
    field: "Attribution",
  },
  {
    path: "/admin/server/backups",
    open: ["button", "Set up a target"],
    form: "Edit target",
    field: "Folder",
  },
] as const;

const away = (path: string) =>
  within(screen.getByRole("navigation", { name: "Administration sections" })).getByRole("link", {
    name: path.endsWith("/network") ? "Map" : "Network and HTTPS",
  });

describe("leaving a form with one Save", () => {
  it.each(FORMS)("$path: asks only when something was changed", async (page) => {
    const { user, location } = await openAdmin(page.path, { isServerAdmin: true });
    if (page.open !== null) {
      await user.click(await screen.findByRole(page.open[0], { name: page.open[1] }));
    }
    const form = await screen.findByRole("form", { name: page.form });
    const field = within(form).getByRole("textbox", { name: page.field });
    await user.type(field, "x");
    await user.click(away(page.path));
    const ask = await screen.findByRole("dialog", {
      name: translate("en", "dashboards.leave.title"),
    });
    expect(within(ask).getByText(translate("en", "common.leave.lostOne"))).toBeTruthy();
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(location().pathname).toBe(page.path);
    expect(field).toHaveProperty("value", "x");

    // Opened and as it was: nothing would be lost.
    await user.clear(field);
    await user.click(away(page.path));
    await waitFor(() => expect(location().pathname).not.toBe(page.path));
  });
});
