import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import type { FakeServer } from "../../test/fakeServer";
import type { FakeAdminState } from "../admin/test/fakeAdmin";
import { openAdmin, sent } from "../admin/test/openAdmin";

/**
 * Changes made one after the other while the server is slow, and changes it refused: what was
 * typed or chosen is stored, or said not to be (docs/quality/ui/bughunt-092.md, ADMIN-1 to 10,
 * 21, 24 and 27).
 */

type Stored = FakeAdminState["serverSettings"][number];

const setting = (key: string, value: unknown): Stored => ({
  key,
  scope: "server",
  value,
  default: value,
  source: "default",
  editable: true,
  version: 0,
  description: key,
  updatedAt: null,
  updatedBy: null,
});

const MAX_ROWS = "/api/admin/settings/datasources.max_rows";

const SETTINGS = [
  setting("datasources.max_response_bytes", 64_000_000),
  setting("sharing.max_expiry_days", 365),
  setting("cors.enabled", true),
  setting("cors.allowed_origins", []),
  setting("cors.allowed_methods", ["GET", "POST", "PUT"]),
  setting("cors.allowed_headers", []),
  setting("cors.allow_credentials", false),
  setting("cors.max_age_secs", 600),
];

const open = (path: string, setupServer?: (server: FakeServer) => void) =>
  openAdmin(path, {
    isServerAdmin: true,
    setup: (admin) => admin.serverSettings.push(...SETTINGS.map((s) => ({ ...s }))),
    ...(setupServer === undefined ? {} : { setupServer }),
  });

const stored = (admin: FakeAdminState, key: string) =>
  admin.serverSettings.find((s) => s.key === key);

const row = (id: string) =>
  waitFor(() => {
    const element = document.getElementById(id);
    if (element === null) {
      throw new Error(`no row ${id}`);
    }
    return within(element);
  });

describe("a settings field", () => {
  it.each(["{Enter}", "{Tab}"])("saves again with %s after a save that failed", async (key) => {
    const { user, admin, server } = await open("/admin/server/datasources");
    const field = (await row("datasources.max_rows")).getByRole("textbox");
    await user.clear(field);
    server.failNext(MAX_ROWS, 503, "busy", "PATCH");
    await user.type(field, "5000{Enter}");
    expect(await screen.findByText(/server is busy/)).toBeTruthy();
    expect(field).toHaveProperty("value", "5000");
    await user.type(field, key, { skipClick: true });
    await waitFor(() => expect(stored(admin, "datasources.max_rows")?.value).toBe(5000));
  });

  it("shows the saved value again when it is kept after a conflict", async () => {
    const { user, admin } = await open("/admin/server/datasources");
    const field = (await row("datasources.max_rows")).getByRole("textbox") as HTMLInputElement;
    const before = field.value;
    // Changed and changed back by someone else: the same value, a newer version.
    Object.assign(stored(admin, "datasources.max_rows") ?? {}, { version: 2 });
    await user.clear(field);
    await user.type(field, "77{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Changed in the meantime" });
    await user.click(within(dialog).getByRole("button", { name: "Keep saved value" }));
    await waitFor(() => expect(field.value).toBe(before));
    expect(stored(admin, "datasources.max_rows")).toMatchObject({ value: 100000, version: 2 });
  });

  it("takes what is typed while the field before it is being saved", async () => {
    const { user, admin, server } = await open("/admin/server/datasources");
    const first = (await row("datasources.max_rows")).getByRole("textbox");
    const next = (await row("datasources.max_response_bytes")).getByRole("textbox");
    const release = server.holdNext(MAX_ROWS);
    await user.clear(first);
    await user.type(first, "5000{Enter}");
    await user.clear(next);
    await user.type(next, "32");
    release();
    await waitFor(() => expect(stored(admin, "datasources.max_rows")?.value).toBe(5000));
    await screen.findByText(/was saved\.$/);
    expect(next).toHaveProperty("value", "32");
  });

  it("keeps what is typed into it while its own value is being saved", async () => {
    const { user, admin, server } = await open("/admin/server/datasources");
    const field = (await row("datasources.max_rows")).getByRole("textbox");
    const release = server.holdNext(MAX_ROWS);
    await user.clear(field);
    await user.type(field, "5000{Enter}");
    await user.type(field, "1");
    release();
    await screen.findByText(/was saved\.$/);
    expect(field).toHaveProperty("value", "50001");
    await user.tab();
    await waitFor(() => expect(stored(admin, "datasources.max_rows")?.value).toBe(50001));
  });

  it("says that a value was refused when its page was left meanwhile", async () => {
    const { user, server } = await open("/admin/server/datasources");
    const field = (await row("datasources.max_rows")).getByRole("textbox");
    const release = server.holdNext(MAX_ROWS);
    await user.clear(field);
    await user.type(field, "0");
    const sections = screen.getByRole("navigation", { name: "Administration sections" });
    await user.click(within(sections).getByRole("link", { name: "General" }));
    await screen.findByRole("heading", { level: 1, name: "General" });
    release();
    const name = translate("en", "admin.settings.datasources.max_rows.label");
    expect(
      await screen.findByText(
        `“${name}” was not saved. The server did not accept this value. Check it and try again.`,
      ),
    ).toBeTruthy();
  });
});

describe("quick changes of one setting", () => {
  it("ends as it was after a double click on a switch", async () => {
    const { user, admin, server } = await open("/admin/server/cors");
    const toggle = (await row("cors.allow_credentials")).getByRole("switch");
    const release = server.holdNext("/api/admin/settings/cors.allow_credentials");
    await user.click(toggle);
    expect(toggle).toHaveProperty("checked", true);
    await user.click(toggle);
    release();
    await waitFor(() => expect(sent(server, "PATCH")).toHaveLength(2));
    await waitFor(() =>
      expect(stored(admin, "cors.allow_credentials")).toMatchObject({ value: false, version: 2 }),
    );
    // Undo of the second save takes back the second click, so it is on.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stored(admin, "cors.allow_credentials")?.value).toBe(true));
  });

  it("stores a choice that is taken back while it is being saved", async () => {
    const { user, admin, server } = await open("/admin/server/appearance");
    const light = await row("appearance.default_theme_light");
    const release = server.holdNext("/api/admin/settings/appearance.default_theme_light");
    await user.click(light.getByRole("radio", { name: /^Paper/ }));
    await user.click(light.getByRole("radio", { name: /^Light/ }));
    release();
    await waitFor(() =>
      expect(stored(admin, "appearance.default_theme_light")).toMatchObject({
        value: "light",
        version: 2,
      }),
    );
  });

  it("stores both of two entries added quickly", async () => {
    const { user, admin, server } = await open("/admin/server/cors");
    const field = (await row("cors.allowed_origins")).getByRole("textbox");
    const release = server.holdNext("/api/admin/settings/cors.allowed_origins");
    await user.type(field, "https://one.example.com{Enter}");
    await user.type(field, "https://two.example.com{Enter}");
    release();
    await waitFor(() =>
      expect(stored(admin, "cors.allowed_origins")?.value).toEqual([
        "https://one.example.com",
        "https://two.example.com",
      ]),
    );
  });

  it("stores both of two boxes changed quickly", async () => {
    const { user, admin, server } = await open("/admin/server/cors");
    const methods = await row("cors.allowed_methods");
    const release = server.holdNext("/api/admin/settings/cors.allowed_methods");
    await user.click(methods.getByRole("checkbox", { name: "POST" }));
    await user.click(methods.getByRole("checkbox", { name: "PUT" }));
    release();
    await waitFor(() => expect(stored(admin, "cors.allowed_methods")?.value).toEqual(["GET"]));
  });

  it("gives an entry back whose save failed", async () => {
    const { user, admin, server } = await open("/admin/server/cors");
    const field = (await row("cors.allowed_origins")).getByRole("textbox");
    server.failNext("/api/admin/settings/cors.allowed_origins", 503, "busy", "PATCH");
    await user.type(field, "https://one.example.com{Enter}");
    expect(await screen.findByText(/server is busy/)).toBeTruthy();
    await waitFor(() => expect(field).toHaveProperty("value", "https://one.example.com"));
    await user.type(field, "{Enter}", { skipClick: true });
    await waitFor(() =>
      expect(stored(admin, "cors.allowed_origins")?.value).toEqual(["https://one.example.com"]),
    );
  });
});

const MAIL = {
  host: "smtp.example.com",
  port: 587,
  security: "starttls" as const,
  username: "kalzit@example.com",
  fromName: "Kalzit",
  fromAddress: "kalzit@example.com",
  replyTo: "",
};

const withMail = (server: FakeServer) => {
  Object.assign(server.areas.mail.view, {
    settings: MAIL,
    hasPassword: true,
    source: "database",
    version: 3,
  });
};

describe("the forms with one Save", () => {
  it("mail: keeps what was typed after a conflict, says so, and saves the next time", async () => {
    const { user, server } = await open("/admin/server/email", withMail);
    const card = within(await screen.findByRole("form", { name: "Mail server" }));
    const host = card.getByRole("textbox", { name: "Host" });
    await user.clear(host);
    await user.type(host, "mail.example.org");
    await user.click(card.getByRole("button", { name: "Send test mail" }));
    await card.findByText("Test mail accepted.");
    server.areas.mail.view = {
      ...server.areas.mail.view,
      settings: { ...MAIL, fromName: "Betrieb" },
      version: 4,
    };
    await user.click(card.getByRole("button", { name: "Save" }));
    const sender = card.getByRole("textbox", { name: translate("en", "settings.mail.fromName") });
    await waitFor(() => expect(sender).toHaveProperty("value", "Betrieb"));
    expect(card.getByText(translate("en", "settings.mail.conflict"))).toBeTruthy();
    expect(host).toHaveProperty("value", "mail.example.org");
    await user.click(card.getByRole("button", { name: "Send test mail" }));
    await card.findByText("Test mail accepted.");
    await user.click(card.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Mail server saved.")).toBeTruthy();
    expect(server.areas.mail.view.settings).toMatchObject({
      host: "mail.example.org",
      fromName: "Betrieb",
    });
  });

  it.each(["99999", "smtp", "0"])("mail: refuses the port %s and sends nothing", async (port) => {
    const { user, server } = await open("/admin/server/email", withMail);
    const card = within(await screen.findByRole("form", { name: "Mail server" }));
    const field = card.getByRole("textbox", { name: "Port" });
    await user.clear(field);
    await user.type(field, port);
    await user.click(card.getByRole("button", { name: "Send test mail" }));
    expect(card.getByText("The port is 1 to 65535.")).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(sent(server, "POST")).not.toContain("/api/admin/mail/test");
    // Empty is the usual port.
    await user.clear(field);
    await user.click(card.getByRole("button", { name: "Send test mail" }));
    expect(await card.findByText("Test mail accepted.")).toBeTruthy();
  });

  it("mail: does not count a change made while the test runs as tested", async () => {
    const { user, server } = await open("/admin/server/email", withMail);
    const card = within(await screen.findByRole("form", { name: "Mail server" }));
    const host = card.getByRole("textbox", { name: "Host" });
    await user.type(host, ".test");
    const release = server.holdNext("/api/admin/mail/test");
    await user.click(card.getByRole("button", { name: "Send test mail" }));
    await user.type(host, "ing");
    release();
    await card.findByText("Test mail accepted.");
    expect(card.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
  });

  it("certificates: keeps what was typed after a conflict, says so, and saves", async () => {
    const { user, server } = await open("/admin/server/network");
    const card = within(
      await screen.findByRole("form", { name: "Automatic certificates (ACME)" }),
    );
    const names = card.getByRole("textbox", { name: "Names" });
    await user.type(names, "kalzit.example.com");
    server.areas.acme.view = {
      ...server.areas.acme.view,
      settings: { ...server.areas.acme.view.settings, email: "other@example.com" },
      version: 7,
    };
    await user.click(card.getByRole("button", { name: "Save" }));
    const email = card.getByRole("textbox", { name: "Contact email" });
    await waitFor(() => expect(email).toHaveProperty("value", "other@example.com"));
    expect(card.getByText(translate("en", "settings.acme.conflict"))).toBeTruthy();
    expect(names).toHaveProperty("value", "kalzit.example.com");
    await user.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(server.areas.acme.view.settings).toMatchObject({
        domains: ["kalzit.example.com"],
        email: "other@example.com",
      }),
    );
  });

  it("map: keeps what was typed after a conflict, says so, and saves", async () => {
    const source = {
      enabled: true,
      urlTemplate: "https://karten.example.org/tiles/{z}/{x}/{y}.png",
      attribution: "Beispiel",
      maxZoom: 14,
      cacheMaxMb: 2048,
      cacheTtlDays: 7,
    };
    const { user, server } = await open("/admin/server/map", (fake) => {
      Object.assign(fake.areas.map.view, { source, version: 1 });
    });
    const card = within(await screen.findByRole("form", { name: "Map image source" }));
    const attribution = card.getByRole("textbox", { name: "Attribution" });
    await user.type(attribution, " und Mitwirkende");
    server.areas.map.view = {
      ...server.areas.map.view,
      source: { ...source, maxZoom: 9 },
      version: 2,
    };
    await user.click(card.getByRole("button", { name: "Save" }));
    expect(await card.findByText(translate("en", "map.admin.conflict"))).toBeTruthy();
    await waitFor(() => expect(card.getByDisplayValue("9")).toBeTruthy());
    expect(card.getByText(translate("en", "map.admin.conflict"))).toBeTruthy();
    expect(attribution).toHaveProperty("value", "Beispiel und Mitwirkende");
    await user.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(server.areas.map.view.source).toMatchObject({
        attribution: "Beispiel und Mitwirkende",
        maxZoom: 9,
      }),
    );
  });

  it("backup target: can be saved after a conflict, and does not call it a failed test", async () => {
    const { user, server } = await openAdmin("/admin/server/backups", {
      isServerAdmin: true,
      setup: (admin) =>
        admin.serverSettings.push(
          setting("backups.schedule_enabled", false),
          setting("backups.interval_hours", 24),
          setting("backups.keep_count", 14),
          setting("backups.encrypt", true),
          setting("backups.allowed_dirs", ["D:\\Backups"]),
        ),
    });
    await user.click(await screen.findByRole("button", { name: "Set up a target" }));
    const form = within(await screen.findByRole("form", { name: "Edit target" }));
    const folder = form.getByRole("textbox", { name: "Folder" });
    await user.type(folder, "D:\\Backups\\Kalzit");
    await user.click(form.getByRole("button", { name: "Test" }));
    await form.findByText(/Test passed/);
    Object.assign(server.areas.server075.backups.view, { version: 5 });
    await user.click(form.getByRole("button", { name: "Save" }));
    expect(
      await form.findByText(translate("en", "serverAdmin.backup.conflict")),
    ).toBeTruthy();
    expect(form.queryByText(/Test failed/)).toBeNull();
    expect(folder).toHaveProperty("value", "D:\\Backups\\Kalzit");
    await user.click(form.getByRole("button", { name: "Test" }));
    await form.findByText(/Test passed/);
    await user.click(form.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Backup target saved.")).toBeTruthy();
  });

  it("network profile: asks before its changes are lost, and only then", async () => {
    const { user } = await open("/admin/server/outbound");
    await user.click(await screen.findByRole("button", { name: "Add profile" }));
    const form = within(await screen.findByRole("form", { name: "New profile" }));
    const name = form.getByRole("textbox", { name: "Name" });
    await user.type(name, "Labor");
    const title = translate("en", "dashboards.leave.title");
    const back = screen.getByRole("button", { name: translate("en", "serverAdmin.outbound.back") });
    const sections = screen.getByRole("navigation", { name: "Administration sections" });
    for (const way of [back, within(sections).getByRole("link", { name: "General" })]) {
      await user.click(way);
      const ask = await screen.findByRole("dialog", { name: title });
      await user.click(within(ask).getByRole("button", { name: "Cancel" }));
      expect(name).toHaveProperty("value", "Labor");
    }
    await user.clear(name);
    await user.click(back);
    expect(await screen.findByRole("list", { name: "Profiles" })).toBeTruthy();
  });
});
