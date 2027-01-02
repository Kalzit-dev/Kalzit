import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { translate } from "../../i18n/i18n";
import { pickOption } from "../../test/select";
import { openAdmin, sent } from "./test/openAdmin";

/**
 * People, teams, roles and the own account while the server is slow or refuses: nothing typed or
 * chosen is dropped without a word (docs/quality/ui/bughunt-092.md, ADMIN-11 to 22, CRAWL-7).
 */

const t = (key: Parameters<typeof translate>[1]) => translate("en", key);

describe("a role", () => {
  it("keeps the description being typed when the name is saved", async () => {
    const { user, admin, server } = await openAdmin("/admin/org/roles/r1");
    const name = await screen.findByLabelText("Name");
    const description = screen.getByLabelText(t("admin.roles.description"));
    const release = server.holdNext("/api/orgs/o1/roles/r1");
    await user.clear(name);
    await user.type(name, "Reviewer{Enter}");
    await user.clear(description);
    await user.type(description, "Reads the log");
    release();
    expect(await screen.findByText("Role “Reviewer” was saved.")).toBeTruthy();
    expect(description).toHaveProperty("value", "Reads the log");
    await user.tab();
    await waitFor(() =>
      expect(admin.roles.find((role) => role.id === "r1")).toMatchObject({
        name: "Reviewer",
        description: "Reads the log",
      }),
    );
  });

  it("stores both of two permissions ticked quickly", async () => {
    const { user, admin, server } = await openAdmin("/admin/org/roles/r1");
    const box = (permission: string) =>
      screen.findByRole("checkbox", { name: new RegExp(`^${permission}`) });
    const release = server.holdNext("/api/orgs/o1/roles/r1");
    await user.click(await box("teams:read"));
    await user.click(await box("roles:read"));
    expect(await box("teams:read")).toHaveProperty("checked", true);
    expect(await box("roles:read")).toHaveProperty("checked", true);
    release();
    await waitFor(() => {
      const held = admin.roles.find((role) => role.id === "r1")?.permissions ?? [];
      expect(held).toContain("teams:read");
      expect(held).toContain("roles:read");
    });
  });

  it("leaves what someone else changed when a box is ticked on an older page", async () => {
    const { user, admin } = await openAdmin("/admin/org/roles/r1");
    const box = await screen.findByRole("checkbox", { name: /^teams:read/ });
    const role = admin.roles.find((candidate) => candidate.id === "r1");
    // Meanwhile one permission came and one went.
    Object.assign(role ?? {}, { permissions: ["users:read"], description: "Theirs" });
    await user.click(box);
    await screen.findByText("Role “Auditor” was saved.");
    expect(role).toMatchObject({
      permissions: ["users:read", "teams:read"],
      description: "Theirs",
    });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(role?.permissions).toEqual(["users:read"]));
  });

  it("asks before a new one that is filled in is lost", async () => {
    const { user, location } = await openAdmin("/admin/org/roles/new");
    await user.type(await screen.findByLabelText("Name"), "Reviewer");
    await user.click(screen.getByRole("link", { name: t("admin.roles.back") }));
    const ask = await screen.findByRole("dialog", { name: t("dashboards.leave.title") });
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(location().pathname).toBe("/admin/org/roles/new");
    // Created, it is not lost: no question on the way to its page.
    await user.click(screen.getByRole("button", { name: t("admin.roles.createSubmit") }));
    await waitFor(() => expect(location().pathname).not.toBe("/admin/org/roles/new"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("a team", () => {
  it("stores the contact address entered while the name is being saved", async () => {
    const { user, admin, server } = await openAdmin("/admin/org/teams/t1");
    const card = within(await screen.findByRole("region", { name: "Settings" }));
    const name = card.getByLabelText("Team name");
    const release = server.holdNext("/api/orgs/o1/teams/t1");
    await user.clear(name);
    await user.type(name, "Betrieb{Enter}");
    await user.type(card.getByLabelText("Contact email"), "betrieb@example.com");
    await user.tab();
    await pickOption(user, card.getByLabelText("Time zone"), "Europe/Berlin");
    release();
    await waitFor(() =>
      expect(admin.teams[0]).toMatchObject({
        name: "Betrieb",
        contactEmail: "betrieb@example.com",
        timeZone: "Europe/Berlin",
      }),
    );
  });

  it("stores both of two roles ticked quickly", async () => {
    const { user, admin, server } = await openAdmin("/admin/org/teams/t1", {
      setup: (state) => {
        if (state.teams[0] !== undefined) state.teams[0].roles = [];
      },
    });
    await user.click(await screen.findByRole("button", { name: "Change… (team roles)" }));
    const dialog = within(await screen.findByRole("dialog", { name: /^Team roles of/ }));
    const release = server.holdNext("/api/orgs/o1/teams/t1/roles");
    await user.click(dialog.getByRole("checkbox", { name: "Auditor" }));
    await user.click(dialog.getByRole("checkbox", { name: "Editor" }));
    release();
    await waitFor(() =>
      expect([...(admin.teams[0]?.roles ?? [])].sort()).toEqual(["editor", "r1"]),
    );
  });

  it("leaves the roles someone else gave when a box is ticked on an older page", async () => {
    const { user, admin } = await openAdmin("/admin/org/teams/t1", {
      setup: (state) => Object.assign(state.teams[0] ?? {}, { roles: ["r1"] }),
    });
    await user.click(
      await screen.findByRole("button", { name: t("admin.teams.changeRolesNamed") }),
    );
    const viewer = await screen.findByRole("checkbox", { name: "Viewer" });
    const team = admin.teams[0];
    Object.assign(team ?? {}, { roles: ["editor"] });
    await user.click(viewer);
    await screen.findByText(t("admin.teams.rolesChanged"));
    expect(team?.roles).toEqual(["editor", "viewer"]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText(t("admin.teams.rolesRestored"));
    expect(team?.roles).toEqual(["editor"]);
  });

  it("finds and offers people over the whole team, not over the first page of it", async () => {
    const { user } = await openAdmin("/admin/org/teams/t1", {
      setup: (state) => {
        state.pageSize = 2;
        const team = state.teams[0];
        if (team !== undefined) {
          team.members = state.members.map((member, index) => ({
            userId: member.userId,
            email: member.email,
            name: member.name,
            role: "member" as const,
            addedAt: index,
          }));
          state.members.push({
            ...(state.members[0] as (typeof state.members)[number]),
            userId: "u77",
            name: "Nora Neu",
            email: "nora@example.com",
          });
        }
      },
    });
    const list = await screen.findByRole("list", { name: "Members" });
    expect(within(list).queryByText("Alan Turing")).toBeNull();
    await user.type(screen.getByRole("searchbox", { name: "Search members" }), "alan");
    expect(await screen.findByText("Alan Turing")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Add… (member)" }));
    const dialog = within(screen.getByRole("dialog", { name: "Add member to team" }));
    await user.click(await dialog.findByLabelText("Member"));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining("Nora Neu")]),
    );
    expect(screen.queryByRole("option", { name: /Alan Turing/ })).toBeNull();
  });

  it("says when it offers only the first people who can be added", async () => {
    const { user } = await openAdmin("/admin/org/teams/t1", {
      setup: (state) => {
        for (let index = 0; index < 20; index += 1) {
          state.members.push({
            ...(state.members[0] as (typeof state.members)[number]),
            userId: `p${index}`,
            name: `Person ${index}`,
            email: `p${index}@example.com`,
          });
        }
      },
    });
    await user.click(await screen.findByRole("button", { name: "Add… (member)" }));
    const dialog = within(screen.getByRole("dialog", { name: "Add member to team" }));
    const only = translate("en", "admin.teams.firstCandidates", { count: 20 });
    expect(await dialog.findByText(only)).toBeTruthy();
    await user.type(dialog.getByRole("searchbox"), "Person 7");
    await waitFor(() => expect(dialog.queryByText(only)).toBeNull());
  });
});

describe("members and invitations", () => {
  it("stores the roles of two members chosen quickly", async () => {
    const { user, admin, server } = await openAdmin("/admin/org/members");
    const list = await screen.findByRole("table", { name: "People" });
    const role = (name: string) => within(list).getByRole("combobox", { name: `Role of ${name}` });
    const release = server.holdNext("/api/orgs/o1/members/u3");
    await pickOption(user, role("Alan Turing"), "r1");
    await pickOption(user, role("Grace Hopper"), "viewer");
    release();
    await waitFor(() => {
      expect(admin.members.find((member) => member.userId === "u3")?.role).toBe("r1");
      expect(admin.members.find((member) => member.userId === "u2")?.role).toBe("viewer");
    });
  });

  it("asks about the own role without the error of an earlier change", async () => {
    const { user, server } = await openAdmin("/admin/org/members", {
      setup: (state) => {
        const me = state.members.find((member) => member.userId === "u1");
        if (me !== undefined) me.role = "admin";
      },
    });
    const list = await screen.findByRole("table", { name: "People" });
    server.failNext("/api/orgs/o1/members/u3", 503, "busy", "PATCH");
    await pickOption(
      user,
      within(list).getByRole("combobox", { name: "Role of Alan Turing" }),
      "editor",
    );
    await screen.findByText(/server is busy/);
    await pickOption(
      user,
      within(list).getByRole("combobox", { name: "Role of Ada Lovelace" }),
      "editor",
    );
    const ask = within(
      await screen.findByRole("dialog", { name: t("admin.members.ownRoleTitle") }),
    );
    expect(ask.queryByText(/server is busy/)).toBeNull();
  });

  it("says when an expired invitation could not be removed", async () => {
    const { user, server } = await openAdmin("/admin/org/members", {
      setupServer: (fake) => {
        fake.areas.mail.invitations.push({
          id: "i2",
          email: "finn@example.com",
          role: "viewer",
          teamId: null,
          teamName: null,
          invitedByName: "Ada Lovelace",
          createdAt: 0,
          expiresAt: 1,
          state: "expired",
          delivery: "sent",
          deliveryDetail: null,
          deliveredAt: 0,
        });
      },
    });
    await user.click(await screen.findByRole("tab", { name: /^Invitations/ }));
    server.failNext("/api/orgs/o1/invitations/i2", 503, "busy", "DELETE");
    await user.click(
      await screen.findByRole("button", {
        name: translate("en", "admin.invitations.removeNamed", { email: "finn@example.com" }),
      }),
    );
    expect(await screen.findByText(/server is busy/)).toBeTruthy();
  });
});

describe("Undo after two quick changes of a role", () => {
  it("goes back to the first of them for a member", async () => {
    const { user, admin, server } = await openAdmin("/admin/org/members");
    const list = await screen.findByRole("table", { name: "People" });
    const role = within(list).getByRole("combobox", { name: "Role of Alan Turing" });
    const stored = () => admin.members.find((member) => member.userId === "u3")?.role;
    const release = server.holdNext("/api/orgs/o1/members/u3");
    await pickOption(user, role, "editor");
    await pickOption(user, role, "r1");
    release();
    await screen.findByText("Alan Turing is now Auditor.");
    expect(stored()).toBe("r1");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stored()).toBe("editor"));
  });

  it("goes back to the first of them for a role in the team", async () => {
    const { user, admin, server } = await openAdmin("/admin/org/teams/t1");
    const role = await screen.findByRole("combobox", {
      name: translate("en", "admin.teams.teamRoleOf", { name: "Grace Hopper" }),
    });
    const stored = () => admin.teams[0]?.members[0]?.role;
    const release = server.holdNext("/api/orgs/o1/teams/t1/members/u2");
    await pickOption(user, role, "member");
    await pickOption(user, role, "maintainer");
    release();
    const team = (name: "member" | "maintainer") =>
      translate("en", "admin.teams.teamRoleChanged", {
        name: "Grace Hopper",
        role: t(`admin.teams.teamRole.${name}`),
      });
    await screen.findByText(team("maintainer"));
    expect(stored()).toBe("maintainer");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText(team("member"));
    expect(stored()).toBe("member");
  });

  it("goes back to the first of them for a service account", async () => {
    const { user, server } = await openAdmin("/admin/org/service-accounts");
    await user.click(await screen.findByRole("button", { name: "export-nightly" }));
    const detail = within(await screen.findByRole("region", { name: "export-nightly" }));
    const role = await detail.findByRole("combobox", {
      name: translate("en", "admin.serviceAccounts.roleOf", { name: "export-nightly" }),
    });
    const path = server.calls.findLast((call) => /service-accounts\/[^/]+$/.test(call.path))?.path;
    const release = server.holdNext(path ?? "");
    await pickOption(user, role, "admin");
    await pickOption(user, role, "editor");
    release();
    const now = (name: string) =>
      translate("en", "admin.serviceAccounts.roleChanged", { name: "export-nightly", role: name });
    await screen.findByText(now("Editor"));
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText(now("Admin"))).toBeTruthy();
  });
});

describe("the own account", () => {
  it("stores the name corrected while the one before it is being saved", async () => {
    const { user, server } = await openAdmin("/account");
    const name = await screen.findByLabelText("Name");
    const release = server.holdNext("/api/me");
    await user.clear(name);
    await user.type(name, "Ada Kign{Enter}");
    await user.clear(name);
    await user.type(name, "Ada King{Enter}");
    release();
    await waitFor(() => expect(server.state.user.name).toBe("Ada King"));
    expect(name).toHaveProperty("value", "Ada King");
  });

  it("stores a time zone and a format chosen one after the other", async () => {
    const { user, server } = await openAdmin("/account");
    const region = within(await screen.findByRole("region", { name: "Language and region" }));
    const zone = await region.findByLabelText("Time zone");
    const release = server.holdNext("/api/me/preferences");
    await pickOption(user, zone, "Europe/Berlin");
    await pickOption(user, region.getByLabelText("Regional format"), "iso");
    await waitFor(() => expect(zone.textContent).toContain("Europe/Berlin"));
    release();
    await waitFor(() =>
      expect(server.state.preferences).toMatchObject({
        timeZone: "Europe/Berlin",
        regionalFormat: "iso",
      }),
    );
  });
});

describe("quotas", () => {
  it("stores both of two limits, and keeps one whose save failed", async () => {
    const { user, admin, server } = await openAdmin("/admin/server/organizations/o1", {
      isServerAdmin: true,
    });
    await user.click(await screen.findByRole("tab", { name: "Quotas" }));
    const members = await screen.findByRole("textbox", { name: "Members" });
    const dashboards = screen.getByRole("textbox", { name: "Dashboards" });
    const path = server.calls.findLast((call) => call.path.includes("quotas"))?.path ?? "";
    const release = server.holdNext(path);
    await user.type(members, "50{Enter}");
    await user.type(dashboards, "60{Enter}");
    release();
    await waitFor(() => expect(admin.quotas["o1:dashboards"]?.serverMax).toBe(60));
    expect(admin.quotas["o1:members"]?.serverMax).toBe(50);

    const method = server.calls.findLast((call) => call.path === path && call.method !== "GET");
    server.failNext(path, 503, "busy", method?.method);
    await user.clear(members);
    await user.type(members, "41{Enter}");
    expect(await screen.findByText(/server is busy/)).toBeTruthy();
    expect(members).toHaveProperty("value", "41");
  });
});

describe("the token that is shown once", () => {
  const create = async (writeText: () => Promise<void>) => {
    const opened = await openAdmin("/admin/org/service-accounts");
    const { user } = opened;
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation(writeText);
    await user.click(await screen.findByRole("button", { name: "export-nightly" }));
    const detail = await screen.findByRole("region", { name: "export-nightly" });
    await user.click(
      await within(detail).findByRole("button", { name: "Create token: export-nightly" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Token for export-nightly" });
    await user.type(within(dialog).getByRole("textbox", { name: "Token name" }), "backup02");
    await user.click(within(dialog).getByRole("button", { name: "Create token" }));
    const shown = within(await screen.findByRole("dialog", { name: "Token created" }));
    await user.click(shown.getByRole("button", { name: "Copy" }));
    return shown;
  };

  it("says for everyone to see that it was copied", async () => {
    const shown = await create(() => Promise.resolve());
    const said = await shown.findByText("Copied");
    expect(said.closest(".visually-hidden")).toBeNull();
  });

  it("says that copying did not work", async () => {
    const shown = await create(() => Promise.reject(new Error("denied")));
    expect(await shown.findByText(t("common.code.copyFailed"))).toBeTruthy();
  });
});

describe("the audit log", () => {
  it("goes back to the first page at once after a double click on Older", async () => {
    const { user } = await openAdmin("/admin/org/audit", {
      setup: (admin) => {
        admin.pageSize = 1;
      },
    });
    const first = (await screen.findByRole("list", { name: "Events" })).textContent;
    const answer = globalThis.fetch;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("cursor=")) await held;
      return answer(input, init);
    });
    const older = screen.getByRole("button", { name: "Older" });
    await user.click(older);
    await user.click(older);
    release();
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Events" }).textContent).not.toBe(first),
    );
    await user.click(screen.getByRole("button", { name: "Newer" }));
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Events" }).textContent).toBe(first),
    );
    expect(screen.getByRole("button", { name: "Newer" })).toHaveProperty("disabled", true);
  });
});

describe("the new address of an account", () => {
  it("is asked for at its field when it is missing", async () => {
    const { user, server } = await openAdmin("/admin/server/users/u2", { isServerAdmin: true });
    await user.click(await screen.findByRole("button", { name: /^Change…/ }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "Send confirmation" }));
    const field = dialog.getByRole("textbox", { name: "New address" });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(dialog.getByText(t("validation.emailInvalid"))).toBeTruthy();
    expect(sent(server, "POST").concat(sent(server, "PUT"))).toEqual([]);
  });
});
