import { act, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MAIL_AT } from "../../test/fakeMail";
import type { FakeServer } from "../../test/fakeServer";
import { pickOption } from "../../test/select";
import type { Invitation } from "./invitationsApi";
import { ALL_PERMISSIONS, openAdmin, sent } from "./test/openAdmin";

function invitation(fields: Partial<Invitation> = {}): Invitation {
  return {
    id: "i1",
    email: "nora@example.com",
    role: "editor",
    teamId: "t1",
    teamName: "Analysts",
    invitedByName: "Ada Lovelace",
    createdAt: MAIL_AT,
    expiresAt: MAIL_AT + 7 * 86_400_000,
    state: "pending",
    delivery: "sent",
    deliveryDetail: null,
    deliveredAt: MAIL_AT,
    ...fields,
  };
}

function seed(...items: Invitation[]) {
  return (server: FakeServer) => {
    server.areas.mail.invitations = items;
  };
}

/** Refuses every read of the paths, not only the next one; the reads are counted by path. */
function refuse(...paths: string[]): Map<string, number> {
  const asked = new Map(paths.map((path) => [path, 0]));
  const inner = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).split("?")[0] ?? "";
    const count = asked.get(path);
    if (count === undefined || (init?.method ?? "GET") !== "GET") {
      return inner(input, init);
    }
    asked.set(path, count + 1);
    return new Response(JSON.stringify({ error: { code: "forbidden", message: "refused" } }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  });
  return asked;
}

/** The tab of the open invitations, then its table. */
async function openInvitations(user: UserEvent) {
  await user.click(await screen.findByRole("tab", { name: /^Invitations/ }));
  return screen.findByRole("table", { name: "Open invitations" });
}

describe("invitations", () => {
  it("keeps the members on screen when what stands above them is refused, without asking on", async () => {
    let asked = new Map<string, number>();
    const invitations = "/api/orgs/o1/invitations";
    const requests = "/api/admin/registrations";
    await openAdmin("/admin/org/members", {
      isServerAdmin: true,
      setupServer: () => {
        asked = refuse(invitations, requests);
      },
    });
    const members = await screen.findByRole("table", { name: "People" });
    // Each time long enough for many rounds, had the page gone on asking.
    const rest = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));
    await rest();
    const settled = new Map(asked);
    await rest();
    expect(asked).toEqual(settled);
    expect(members.isConnected).toBe(true);
    for (const path of [invitations, requests]) {
      // By the page, and by the list that mounts after the refusal.
      expect(asked.get(path), path).toBeGreaterThanOrEqual(1);
      expect(asked.get(path), path).toBeLessThanOrEqual(4);
    }
  });

  it("invites by mail after checking every address, and lists the open invitations", async () => {
    const { user, server } = await openAdmin("/admin/org/members");
    await user.click(await screen.findByRole("button", { name: "Invite" }));
    const dialog = screen.getByRole("dialog", { name: "Invite people" });
    await user.type(
      within(dialog).getByLabelText("Email addresses"),
      "nora@example.com, ole@muellersoehne",
    );
    await user.click(within(dialog).getByRole("button", { name: "Send 2 invitations" }));
    expect(within(dialog).getByText("“ole@muellersoehne” is not a complete address.")).toBeTruthy();
    expect(sent(server, "POST")).not.toContain("/api/orgs/o1/invitations");

    await user.type(within(dialog).getByLabelText("Email addresses"), ".example");
    await pickOption(user, within(dialog).getByLabelText("Role"), "editor");
    await pickOption(user, within(dialog).getByLabelText("Team"), "t1");
    await user.click(within(dialog).getByRole("button", { name: "Send 2 invitations" }));
    expect(await screen.findByText("Invitations sent: 2.")).toBeTruthy();
    expect(
      server.calls.find(
        (call) => call.method === "POST" && call.path === "/api/orgs/o1/invitations",
      )?.body,
    ).toEqual({
      emails: ["nora@example.com", "ole@muellersoehne.example"],
      role: "editor",
      teamId: "t1",
    });
    const list = await openInvitations(user);
    expect(within(list).getAllByRole("row").slice(1)).toHaveLength(2);
    expect(within(list).getAllByText("Delivered")).toHaveLength(2);
  });

  it("hands out the links to pass on without a mail server", async () => {
    const { user } = await openAdmin("/admin/org/members", {
      setupServer: (server) => {
        server.areas.mail.mailed = false;
      },
    });
    await user.click(await screen.findByRole("button", { name: "Invite" }));
    const dialog = screen.getByRole("dialog", { name: "Invite people" });
    await user.type(within(dialog).getByLabelText("Email addresses"), "nora@example.com");
    await user.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    const created = await screen.findByRole("dialog", { name: "Invitation created" });
    const link = within(created).getByLabelText("Link for nora@example.com") as HTMLInputElement;
    expect(link.value).toMatch(/^https:\/\/kalzit\.example\.com\/invite#/);
    expect(within(created).getByText(/No mail server is set up\./)).toBeTruthy();
    const copying = vi.spyOn(navigator.clipboard, "writeText");
    copying.mockRejectedValueOnce(new Error("denied"));
    const copy = within(created).getByRole("button", {
      name: "Copy the link for nora@example.com",
    });
    await user.click(copy);
    expect(await screen.findByText("Copying did not work. Select the text instead.")).toBeTruthy();
    await user.click(copy);
    expect(await screen.findByText("Link copied.")).toBeTruthy();
    expect(copying).toHaveBeenLastCalledWith(link.value);
    // Information only: one Close, the X in the title line, and no button at the bottom.
    expect(within(created).getAllByRole("button", { name: "Close" })).toHaveLength(1);
    expect(within(created).queryByRole("button", { name: "Done" })).toBeNull();
    await user.click(within(created).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const list = await openInvitations(user);
    expect(within(list).getByText("Link to pass on")).toBeTruthy();
  });

  it("names the address the server refused", async () => {
    const { user } = await openAdmin("/admin/org/members", {
      setupServer: (server) => {
        server.areas.mail.inviteAnswer = {
          status: 409,
          code: "conflict",
          field: "emails",
          reason: "mail.invite_already_member",
          params: { email: "grace@example.com" },
        };
      },
    });
    await user.click(await screen.findByRole("button", { name: "Invite" }));
    const dialog = screen.getByRole("dialog", { name: "Invite people" });
    await user.type(within(dialog).getByLabelText("Email addresses"), "grace@example.com");
    await user.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(
      await within(dialog).findByText("“grace@example.com” is a member already."),
    ).toBeTruthy();
  });

  it("shows a refused mail with the server's answer", async () => {
    const { user } = await openAdmin("/admin/org/members", {
      setupServer: seed(
        invitation({ delivery: "failed", deliveryDetail: "550 5.1.1 mailbox unknown" }),
      ),
    });
    const list = await openInvitations(user);
    expect(within(list).getByText("Refused")).toBeTruthy();
    expect(within(list).getByText("550 5.1.1 mailbox unknown")).toBeTruthy();
    expect(within(list).getByText("Editor · Analysts")).toBeTruthy();
    expect(within(list).getByText("Ada Lovelace")).toBeTruthy();
  });

  it("sends again, revokes after asking, and invites expired ones again", async () => {
    const { user, server } = await openAdmin("/admin/org/members", {
      setupServer: seed(
        invitation(),
        invitation({ id: "i2", email: "finn@example.com", state: "expired" }),
      ),
    });
    const list = await openInvitations(user);
    await user.click(within(list).getByRole("button", { name: "Send again to nora@example.com" }));
    expect(
      await screen.findByText("New link sent to nora@example.com; the old one no longer works."),
    ).toBeTruthy();

    expect(within(list).getByText("expired")).toBeTruthy();
    await user.click(within(list).getByRole("button", { name: "Invite again: finn@example.com" }));
    await waitFor(() =>
      expect(server.areas.mail.invitations.find((i) => i.id === "i2")?.state).toBe("pending"),
    );

    await user.click(
      within(list).getByRole("button", { name: "Revoke the invitation to nora@example.com" }),
    );
    const confirm = screen.getByRole("dialog", { name: "Revoke invitation" });
    expect(
      within(confirm).getByText("The link to nora@example.com no longer works afterwards."),
    ).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "Revoke" }));
    expect(await screen.findByText("Invitation to nora@example.com revoked.")).toBeTruthy();
    expect(server.areas.mail.invitations.map((i) => i.id)).toEqual(["i2"]);
  });

  it("copies a pending invitation's link again", async () => {
    const { user } = await openAdmin("/admin/org/members", {
      setupServer: seed(
        invitation({ delivery: "none", deliveredAt: null }),
        invitation({ id: "i2", email: "mailed@example.com" }),
      ),
    });
    const list = await openInvitations(user);
    // A link that went by mail is sent again, never copied.
    expect(
      within(list).queryByRole("button", { name: "Copy link for mailed@example.com" }),
    ).toBeNull();
    await user.click(within(list).getByRole("button", { name: "Copy link for nora@example.com" }));
    expect(await screen.findByText("Link copied.")).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe("https://kalzit.example.com/invite#token-i1");
  });

  it("counts the lists on their tabs and says when none is open", async () => {
    const { user, location } = await openAdmin("/admin/org/members", {
      setupServer: seed(invitation()),
    });
    const tab = await screen.findByRole("tab", { name: "Invitations 1" });
    expect(screen.queryByRole("table", { name: "Open invitations" })).toBeNull();
    await user.click(tab);
    // The address names the list, so a reload and a link lead to it.
    expect(location().hash).toBe("invitations");
    const list = await screen.findByRole("table", { name: "Open invitations" });
    expect(screen.queryByRole("table", { name: "People" })).toBeNull();
    await user.click(
      within(list).getByRole("button", { name: "Revoke the invitation to nora@example.com" }),
    );
    await user.click(
      within(screen.getByRole("dialog", { name: "Revoke invitation" })).getByRole("button", {
        name: "Revoke",
      }),
    );
    expect(await screen.findByText("No open invitations")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Invitations 0" })).toBeTruthy();
  });

  it("is hidden without users:invite", async () => {
    await openAdmin("/admin/org/members", {
      permissions: ALL_PERMISSIONS.filter((permission) => permission !== "users:invite"),
      setupServer: seed(invitation()),
    });
    await screen.findByRole("table", { name: "People" });
    expect(screen.queryByRole("button", { name: "Invite" })).toBeNull();
    expect(screen.queryByRole("tab", { name: /^Invitations/ })).toBeNull();
  });

  it("sends a member the password link from the row menu", async () => {
    const { user, server } = await openAdmin("/admin/org/members");
    const list = await screen.findByRole("table", { name: "People" });
    await user.click(within(list).getByRole("button", { name: "More for Grace Hopper" }));
    await user.click(await screen.findByRole("menuitem", { name: "Send password link" }));
    expect(await screen.findByText("Password link sent to grace@example.com.")).toBeTruthy();
    expect(server.areas.mail.passwordLinks).toEqual(["u2"]);
  });

  it("says when the server sends no mail for a password link", async () => {
    const { user } = await openAdmin("/admin/org/members", {
      setupServer: (server) => {
        server.areas.mail.passwordLinkAnswer = {
          status: 409,
          code: "conflict",
          reason: "mail.reset_unavailable",
        };
      },
    });
    const list = await screen.findByRole("table", { name: "People" });
    await user.click(within(list).getByRole("button", { name: "More for Grace Hopper" }));
    await user.click(await screen.findByRole("menuitem", { name: "Send password link" }));
    expect(
      await screen.findByText(
        "This server does not send mail. A server admin can set a new password under Users.",
      ),
    ).toBeTruthy();
  });
});
