import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import type { OrgPermissions } from "../../org/useOrg";
import { stubPhone } from "../../test/matchMedia";
import { openAdmin } from "../admin/test/openAdmin";
import {
  columnWidth,
  FRAME_SECTIONS,
  findFrameSection,
  framePath,
  frameSectionAt,
  type Level,
} from "./frame";
import { legacyAddress, SETTINGS_ADDRESSES } from "./legacy";
import { ALL_SECTIONS, SECTIONS, type SettingsAccess } from "./sections";

/** An access with these permissions in organization o1, or without an organization. */
function accessOf(
  permissions: readonly string[],
  isServerAdmin: boolean,
  orgId: string | undefined = "o1",
): SettingsAccess {
  const granted = new Set(permissions);
  const value: OrgPermissions = {
    has: (permission) => granted.has(permission),
    isServerAdmin,
    loaded: true,
  } as OrgPermissions;
  return { permissions: value, orgId };
}

const ACCESSES: readonly SettingsAccess[] = [
  accessOf([], false),
  accessOf([], false, undefined),
  accessOf(["users:read", "teams:read"], false),
  accessOf(["settings:read"], false),
  accessOf(["settings:read", "settings:write", "plugins:configure", "audit:read"], false),
  accessOf([], true),
  accessOf([], true, undefined),
  accessOf(["settings:read", "settings:write", "audit:read"], true),
];

/** The redirect table of step 1: every earlier address and where it leads now. */
const OLD_TO_NEW: readonly [string, string][] = [
  ["/settings/appearance", "/admin/server/appearance"],
  ["/settings/general", "/admin/server/general"],
  ["/settings/network", "/admin/server/network"],
  ["/settings/outbound", "/admin/server/outbound"],
  ["/settings/cors", "/admin/server/cors"],
  ["/settings/security", "/admin/server/security"],
  ["/settings/sharing", "/admin/server/sharing"],
  ["/settings/signin", "/admin/server/signin"],
  ["/settings/registration", "/admin/server/registration"],
  ["/settings/email", "/admin/server/email"],
  ["/settings/datasources", "/admin/server/datasources"],
  ["/settings/map", "/admin/server/map"],
  ["/settings/graph", "/admin/server/graph"],
  ["/settings/plugins", "/admin/server/plugins"],
  ["/settings/plugins/kalzit-demo", "/admin/server/plugins/kalzit-demo"],
  ["/settings/ai", "/admin/server/ai"],
  ["/settings/alerting", "/admin/server/alerting"],
  ["/settings/reports", "/admin/server/reports"],
  ["/settings/storage", "/admin/server/storage"],
  ["/settings/accountRules", "/admin/server/account-rules"],
  ["/settings/quotas", "/admin/server/quotas"],
  ["/settings/backups", "/admin/server/backups"],
  ["/settings/updates", "/admin/server/updates"],
  ["/settings/transfer", "/admin/server/transfer"],
  ["/settings/about", "/admin/server/about"],
  ["/settings/organization", "/admin/org/general"],
  ["/settings/org-sharing", "/admin/org/sharing"],
  ["/settings/org-ai", "/admin/org/ai"],
  ["/settings/org-alerting", "/admin/org/alerting"],
  ["/settings/org-reports", "/admin/org/reports"],
  ["/settings/org-graph", "/admin/org/graph"],
  ["/settings/org-plugins", "/admin/org/plugins"],
  ["/settings/org-apps", "/admin/org/apps"],
  ["/settings/profile", "/account/profile"],
  ["/settings/account-security", "/account/security"],
  ["/settings/shortcuts", "/account/shortcuts"],
  ["/settings/my-shares", "/account/shares"],
  ["/settings/no-such-section", "/settings"],
  ["/account", "/account/profile"],
  ["/admin/members", "/admin/org/members"],
  ["/admin/teams", "/admin/org/teams"],
  ["/admin/teams/t1", "/admin/org/teams/t1"],
  ["/admin/roles", "/admin/org/roles"],
  ["/admin/roles/r1", "/admin/org/roles/r1"],
  ["/admin/service-accounts", "/admin/org/service-accounts"],
  ["/admin/shares", "/admin/org/shares"],
  ["/admin/provisioning", "/admin/org/provisioning"],
  ["/admin/audit", "/admin/org/audit"],
  ["/admin/usage", "/admin/org/usage"],
  ["/admin/settings", "/admin/org/general"],
  ["/admin/server/settings", "/admin/server/appearance"],
];

describe("the addresses of Konto and Verwaltung", () => {
  it("leads every earlier address to its new one", () => {
    for (const [old, now] of OLD_TO_NEW) {
      expect(legacyAddress(old), old).toBe(now);
    }
  });

  it("leaves the new addresses and the other pages alone", () => {
    for (const path of [
      "/admin",
      "/admin/org/members",
      "/admin/server/users",
      "/admin/server/users/u1",
      "/admin/server/organizations/o1",
      "/admin/server/updates",
      "/account/profile",
      "/members",
      "/dashboards",
    ]) {
      expect(legacyAddress(path), path).toBeUndefined();
    }
  });

  it("gives every earlier settings section a place that shows that section", () => {
    for (const section of SECTIONS) {
      const target = SETTINGS_ADDRESSES[section.id];
      expect(target, section.id).toBeDefined();
      const place = frameSectionAt(target ?? "");
      expect(place?.settings, section.id).toBe(section.id);
      expect(framePath(place ?? { level: "org", slug: "" })).toBe(target);
    }
  });

  it("lists every section once per level, with an address of its own", () => {
    const seen = new Set<string>();
    for (const section of FRAME_SECTIONS) {
      const path = framePath(section);
      expect(seen.has(path), path).toBe(false);
      seen.add(path);
      expect(findFrameSection(section.level, section.slug)).toBe(section);
    }
  });

  it("keeps the order and groups of the board (D2)", () => {
    const listed = (level: Level) =>
      FRAME_SECTIONS.filter((section) => section.level === level).map((section) => section.slug);
    expect(listed("server")).toEqual([
      "users",
      "organizations",
      "signin",
      "registration",
      "security",
      "account-rules",
      "general",
      "appearance",
      "signin-page",
      "network",
      "outbound",
      "cors",
      "email",
      "datasources",
      "graph",
      "map",
      "sharing",
      "collaboration",
      "alerting",
      "reports",
      "ai",
      "plugins",
      "storage",
      "quotas",
      "backups",
      "updates",
      "instances",
      "audit",
      "usage",
      "transfer",
      "about",
    ]);
    // Export and import shows here only for an organization's admins without the server's.
    expect(listed("org")).toEqual([
      "members",
      "teams",
      "roles",
      "service-accounts",
      "general",
      "sharing",
      "collaboration",
      "alerting",
      "reports",
      "ai",
      "graph",
      "plugins",
      "apps",
      "shares",
      "provisioning",
      "audit",
      "usage",
      "transfer",
    ]);
    expect(listed("account")).toEqual(["profile", "security", "shortcuts", "shares"]);
    const groups = new Set(
      FRAME_SECTIONS.filter((section) => section.level === "server").map((s) => s.group),
    );
    expect(groups.size).toBe(5);
  });

  it("opens a settings section to the same people as before", () => {
    for (const access of ACCESSES) {
      for (const section of SECTIONS) {
        const places = FRAME_SECTIONS.filter((place) => place.settings === section.id);
        const opens = places.some((place) => (place.open ?? place.visible)(access));
        expect(opens, section.id).toBe(section.visible(access));
      }
    }
  });
});

describe("a section that is not in the product yet", () => {
  const hidden = ALL_SECTIONS.filter((section) => section.hidden === true);
  const still = hidden.some((section) => section.id === "collaboration");

  it("has no place, and its address among the earlier ones leads to the settings' start", () => {
    for (const section of hidden) {
      expect(FRAME_SECTIONS.some((place) => place.settings === section.id)).toBe(false);
      expect(legacyAddress(`/settings/${section.id}`)).toBe("/settings");
    }
  });

  it.runIf(still)("opens like no section at all", async () => {
    const shown: (string | null | undefined)[] = [];
    for (const slug of ["collaboration", "no-such-section"]) {
      await openAdmin(`/admin/server/${slug}`, { isServerAdmin: true });
      await screen.findByRole("heading", { name: "No access" });
      shown.push(document.querySelector("main")?.textContent);
      cleanup();
    }
    expect(shown[0]).toBe(shown[1]);
  });
});

// The UI sweep (e2e/sweep/pages.ts) opens the settings sections its person, the owner and server
// admin, sees listed: none may drop out.
it("gives a server admin who owns the organization every settings section", () => {
  const owner = {
    permissions: { has: () => true, isServerAdmin: true, loaded: true },
    orgId: "o1",
  };
  const reached = FRAME_SECTIONS.filter((s) => s.settings !== undefined && s.visible(owner));
  expect(reached.map(framePath).sort()).toEqual(Object.values(SETTINGS_ADDRESSES).sort());
});

describe("the frame", () => {
  it("shows a server admin the switch, the groups and the section in the trail", async () => {
    const { user, location } = await openAdmin("/admin/server/network", { isServerAdmin: true });
    const nav = await screen.findByRole("navigation", { name: "Administration sections" });
    const current = within(nav).getByRole("link", { name: "Network and HTTPS" });
    expect(current.getAttribute("aria-current")).toBe("page");
    for (const group of ["People", "Access", "Basics", "Features", "Operations"]) {
      expect(within(nav).getByText(group)).toBeTruthy();
    }
    expect(
      await screen.findByRole("heading", { level: 1, name: "Network and HTTPS" }),
    ).toBeTruthy();
    const trail = screen.getByRole("navigation", { name: "Breadcrumbs" });
    expect(within(trail).getByRole("link", { name: "Administration" })).toBeTruthy();
    expect(within(trail).getByRole("link", { name: "Server" })).toBeTruthy();

    // The switch opens the organization's level at its first section.
    await user.click(within(nav).getByRole("radio", { name: "Organization" }));
    await waitFor(() => expect(location().pathname).toBe("/admin/org/members"));
    expect(within(nav).getByText("People and permissions")).toBeTruthy();
    // And back: the server's section opened last.
    await user.click(within(nav).getByRole("radio", { name: "Server" }));
    await waitFor(() => expect(location().pathname).toBe("/admin/server/network"));
  });

  it("shows an organization admin only the organization, by name, without a switch", async () => {
    await openAdmin("/admin/org/general", {
      isServerAdmin: false,
      permissions: ["settings:read", "settings:write", "users:read", "users:write"],
    });
    const nav = await screen.findByRole("navigation", { name: "Administration sections" });
    expect(within(nav).queryByRole("radiogroup")).toBeNull();
    expect(within(nav).getByText("Analytical Engines")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Members" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Export and import" })).toBeTruthy();
    expect(within(nav).queryByRole("link", { name: "Roles" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Users" })).toBeNull();
  });

  it("refuses a server section to an organization admin", async () => {
    await openAdmin("/admin/server/network", {
      isServerAdmin: false,
      permissions: ["settings:read", "users:write"],
    });
    expect(await screen.findByText("You cannot open this section.")).toBeTruthy();
    const trail = screen.getByRole("navigation", { name: "Breadcrumbs" });
    expect(within(trail).queryByText("Network and HTTPS")).toBeNull();
  });

  it("names no Verwaltung in the trail for who may not open it (#618 review, L3)", async () => {
    // A section a permission of its own opens, without the administration.
    await openAdmin("/admin/org/provisioning", {
      isServerAdmin: false,
      permissions: ["provisioning:read"],
    });
    const trail = await screen.findByRole("navigation", { name: "Breadcrumbs" });
    expect(within(trail).getByText("Provisioning")).toBeTruthy();
    expect(within(trail).queryByText("Administration")).toBeNull();
    expect(within(trail).queryByText("Analytical Engines")).toBeNull();
    cleanup();
    // "No access": the page's heading says it, no trail leads into Verwaltung.
    await openAdmin("/admin/org/roles", { isServerAdmin: false, permissions: ["teams:read"] });
    expect(await screen.findByText("No access")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Breadcrumbs" })).toBeNull();
  });

  it("leads an earlier address to the new one, with the setting kept", async () => {
    const { location } = await openAdmin("/settings/network#server.public_url", {
      isServerAdmin: true,
    });
    await waitFor(() => expect(location().pathname).toBe("/admin/server/network"));
    expect(location().hash).toBe("server.public_url");
  });

  it("opens the earlier settings start on Konto for a member", async () => {
    const { location } = await openAdmin("/settings", { isServerAdmin: false, permissions: [] });
    await waitFor(() => expect(location().pathname).toBe("/account/profile"));
    const nav = await screen.findByRole("navigation", { name: "Account sections" });
    expect(within(nav).getByRole("link", { name: "Profile and language" })).toBeTruthy();
    expect(within(nav).queryByRole("radiogroup")).toBeNull();
  });

  it("opens Verwaltung on the section used last", async () => {
    const first = await openAdmin("/admin", { isServerAdmin: true });
    await waitFor(() => expect(first.location().pathname).toBe("/admin/org/members"));
    first.view.unmount();
    const again = await openAdmin("/admin/server/cors", { isServerAdmin: true });
    await screen.findByRole("heading", { level: 1, name: "CORS" });
    again.view.unmount();
    const last = await openAdmin("/admin", { isServerAdmin: true });
    await waitFor(() => expect(last.location().pathname).toBe("/admin/server/cors"));
  });

  it.each([
    { from: "/account/shortcuts", start: "/account", other: "/admin", ends: /^\/admin\/./ },
    {
      from: "/admin/server/cors",
      start: "/admin",
      other: "/account",
      ends: /^\/account\/profile$/,
    },
  ])("follows to $other while the section $start opens still loads", async (way) => {
    const { app, location } = await openAdmin(way.from, { isServerAdmin: true });
    await screen.findByRole("heading", { level: 1 });
    // The start page is on its way to a section when the other place is asked for.
    const stop = app.router.subscribe("onBeforeNavigate", ({ toLocation }) => {
      if (toLocation.pathname.startsWith(`${way.start}/`)) {
        stop();
        queueMicrotask(() => void app.router.navigate({ to: way.other as "/" }));
      }
    });
    act(() => void app.router.navigate({ to: way.start as "/" }));
    await waitFor(() => expect(location().pathname).toMatch(way.ends));
    await nextFrames(5);
    expect(location().pathname).toMatch(way.ends);
  });

  it("gives no title the focus later when a section was not opened after all", async () => {
    const { app, user, location } = await openAdmin("/admin/server/network", {
      isServerAdmin: true,
    });
    const form = await screen.findByRole("form", { name: "Automatic certificates (ACME)" });
    await user.type(within(form).getByRole("textbox", { name: "Names" }), "x");
    const nav = screen.getByRole("navigation", { name: "Administration sections" });
    await user.click(within(nav).getByRole("link", { name: "CORS" }));
    const ask = await screen.findByRole("dialog", {
      name: translate("en", "dashboards.leave.title"),
    });
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(location().pathname).toBe("/admin/server/network");
    await user.clear(within(form).getByRole("textbox", { name: "Names" }));

    // Another section by another way: the title asked for before does not take the focus there.
    act(() => (document.activeElement as HTMLElement).blur());
    await act(() => app.router.navigate({ to: "/admin/server/map" as "/" }));
    await screen.findByRole("heading", { level: 1, name: "Map" });
    await nextFrames(5);
    // Nothing had it, so the shell gave it to the main area (AppShell).
    expect(document.activeElement?.id).toBe("main");
  });
});

/** Lets the page draw `count` more times. */
async function nextFrames(count: number) {
  await act(async () => {
    for (let frame = 0; frame < count; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

describe("Konto and Verwaltung on a phone (board SettingsRedesign2, frame 13)", () => {
  it("starts with the list as a page and opens a section alone, with a way back", async () => {
    stubPhone();
    const { user, location } = await openAdmin("/admin", { isServerAdmin: true });
    expect(await screen.findByRole("heading", { level: 1, name: "Administration" })).toBeTruthy();
    expect(document.title).toBe("Administration – Kalzit");
    expect(location().pathname).toBe("/admin");
    const nav = screen.getByRole("navigation", { name: "Administration sections" });
    expect(within(nav).queryByRole("combobox", { name: "Section" })).toBeNull();

    // The switch shows the other level's list, not one of its sections.
    await user.click(within(nav).getByRole("radio", { name: "Server" }));
    await waitFor(() => expect(location().pathname).toBe("/admin/server"));
    await user.click(await screen.findByRole("link", { name: "Network and HTTPS" }));

    const title = await screen.findByRole("heading", { level: 1, name: "Network and HTTPS" });
    expect(screen.queryByRole("navigation", { name: "Administration sections" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(title));
    // The top bar: the place and the level above the section's name.
    const trail = screen.getByRole("navigation", { name: "Breadcrumbs" });
    expect(within(trail).getByRole("link", { name: "Administration · Server" })).toBeTruthy();

    await user.click(screen.getByRole("link", { name: "Back to Server" }));
    const entry = await screen.findByRole("link", { name: "Network and HTTPS" });
    expect(location().pathname).toBe("/admin/server");
    await waitFor(() => expect(document.activeElement).toBe(entry));
    cleanup();

    // The next visit starts on the level used last.
    await openAdmin("/admin", { isServerAdmin: true });
    expect(await screen.findByRole("link", { name: "Network and HTTPS" })).toBeTruthy();
  });

  it("lists the account's sections, and leads back to them", async () => {
    stubPhone();
    const { user, location } = await openAdmin("/account", {
      isServerAdmin: false,
      permissions: [],
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeTruthy();
    expect(location().pathname).toBe("/account");
    const nav = screen.getByRole("navigation", { name: "Account sections" });
    await user.click(within(nav).getByRole("link", { name: "Keyboard shortcuts" }));
    expect(await screen.findByRole("link", { name: "Back to Account" })).toBeTruthy();
    expect(location().pathname).toBe("/account/shortcuts");
  });

  it("stays on the section that was opened, whichever was open before", async () => {
    stubPhone();
    const { user, location } = await openAdmin("/admin/server", { isServerAdmin: true });
    for (const name of ["Network and HTTPS", "CORS"]) {
      await user.click(await screen.findByRole("link", { name }));
      const title = await screen.findByRole("heading", { level: 1, name });
      await waitFor(() => expect(document.activeElement).toBe(title));
      await user.click(screen.getByRole("link", { name: "Back to Server" }));
      await waitFor(() => expect(location().pathname).toBe("/admin/server"));
    }
  });

  it("goes back in the history to the list, by its line and by the browser's Back", async () => {
    stubPhone();
    const { app, user, location } = await openAdmin("/admin/server", { isServerAdmin: true });
    const place = () => app.router.history.location.state.__TSR_index;
    const list = place();
    const name = "Network and HTTPS";
    for (const back of [
      () => user.click(screen.getByRole("link", { name: "Back to Server" })),
      // Not returned: outside its own call React's `act` has no test environment to wait in.
      () => {
        act(() => app.router.history.back());
      },
    ]) {
      await user.click(await screen.findByRole("link", { name }));
      await screen.findByRole("heading", { level: 1, name });
      expect(place()).toBe(list + 1);
      await back();
      const entry = await screen.findByRole("link", { name });
      expect(location().pathname).toBe("/admin/server");
      expect(place()).toBe(list);
      await waitFor(() => expect(document.activeElement).toBe(entry));
    }

    // A tab of the section is no step of its own: the line still goes back to the list.
    await user.click(screen.getByRole("link", { name: "Sign-in" }));
    await user.click(await screen.findByRole("tab", { name: /^Group mapping/ }));
    await waitFor(() => expect(location().hash).toBe("mappings"));
    await user.click(screen.getByRole("link", { name: "Back to Server" }));
    await screen.findByRole("link", { name });
    expect(place()).toBe(list);
    cleanup();

    // Opened by its address there is no list before it: the line leads to one.
    const direct = await openAdmin("/admin/server/network", { isServerAdmin: true });
    await direct.user.click(await screen.findByRole("link", { name: "Back to Server" }));
    const entry = await screen.findByRole("link", { name });
    await waitFor(() => expect(document.activeElement).toBe(entry));
  });

  it("gives a section found by its name the focus, also one of the account", async () => {
    stubPhone();
    const { user, location } = await openAdmin("/admin/server", { isServerAdmin: true });
    for (const [name, path] of [
      ["Network and HTTPS", "/admin/server/network"],
      ["Keyboard shortcuts", "/account/shortcuts"],
    ] as const) {
      await user.type(await screen.findByRole("combobox", { name: "Search settings" }), name);
      await user.click(await screen.findByRole("option", { name }));
      const title = await screen.findByRole("heading", { level: 1, name });
      expect(location().pathname).toBe(path);
      await waitFor(() => expect(document.activeElement).toBe(title));
      if (path === "/admin/server/network") {
        await user.click(screen.getByRole("link", { name: "Back to Server" }));
      }
    }
  });

  it("keeps a page's actions in a bar, and a page below a section its own way back", async () => {
    stubPhone();
    await openAdmin("/admin/org/teams", { isServerAdmin: true });
    const bar = await screen.findByRole("region", { name: "Actions of this page" });
    expect((await within(bar).findAllByRole("button")).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Back to Analytical Engines" })).toBeTruthy();
    cleanup();

    await openAdmin("/admin/org/teams/t1", { isServerAdmin: true });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Back to Analytical Engines" })).toBeNull();
  });
});

describe("the width of the column", () => {
  it("is the whole room for a list, the content width for one entry of it and for settings", () => {
    for (const path of [
      "/admin/org/members",
      "/admin/org/audit",
      "/admin/server/users",
      "/admin/server/instances/",
    ]) {
      expect(columnWidth(path), path).toBe("full");
    }
    expect(columnWidth("/admin/org/teams/t1")).toBe("list");
    expect(columnWidth("/admin/server/organizations/o1")).toBe("list");
    expect(columnWidth("/admin/server/updates")).toBe("list");
    expect(columnWidth("/admin/server/network")).toBe("settings");
    expect(columnWidth("/admin")).toBe("settings");
  });
});
