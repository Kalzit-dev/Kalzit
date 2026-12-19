import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { overrideSwitch } from "../../lib/switches";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { FAKE_STATUS_ON } from "./test/fakeAlerting";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

function mail(patch: Record<string, unknown> = {}) {
  return {
    id: "cp1",
    name: "Bereitschaft Lager",
    kind: "mail",
    language: "de",
    recipients: ["bereitschaft@mousewerk.test", "j.berger@mousewerk.test"],
    lastDelivery: { at: Date.now() - 60_000, ok: true, error: null },
    rules: 3,
    policies: 1,
    version: 1,
    updatedAt: 0,
    ...patch,
  };
}

function webhook(patch: Record<string, unknown> = {}) {
  return {
    id: "cp2",
    name: "Lager-Webhook",
    kind: "webhook",
    language: "de",
    url: "https://hooks.lager.test/kalzit",
    host: "hooks.lager.test",
    lastDelivery: { at: Date.now() - 120_000, ok: false, error: "timeout" },
    rules: 0,
    policies: 2,
    version: 1,
    updatedAt: 0,
    ...patch,
  };
}

function open(
  path: string,
  role: string,
  setup?: (server: ReturnType<typeof installFakeServer>) => void,
) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "MouseWerk", role }] },
  });
  server.areas.alerting.status = { ...FAKE_STATUS_ON };
  setup?.(server);
  return { server, ...renderApp(path) };
}

beforeEach(() => overrideSwitch("alerting", true));
afterEach(() => window.localStorage.clear());

describe("the contact points with the alerting switch (board Redesign089, frame 15)", () => {
  it("lists name with kind and target, the last delivery as a word and who uses it", async () => {
    open("/alerting/contact-points", "admin", (s) => {
      s.areas.alerting.contactPoints = [mail(), webhook()];
    });
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Contact pointLast deliveryUsed by/),
      expect.stringContaining("Bereitschaft LagerMail · 2 recipients · Germandelivered"),
      expect.stringContaining("Lager-WebhookWebhook · hooks.lager.testfailed"),
    ]);
    expect(within(rows[1] as HTMLElement).getByText("3 rules directly · 1 policy")).toBeTruthy();
    // A failed delivery says why and whom it affects.
    expect(
      within(rows[2] as HTMLElement).getByText("no answer within 10 seconds · affects 2 policies"),
    ).toBeTruthy();
    // The name opens the contact point's own page; "Test" stands in the row.
    expect(
      within(rows[1] as HTMLElement)
        .getByRole("link", { name: "Bereitschaft Lager" })
        .getAttribute("href"),
    ).toBe("/alerting/contact-points/cp1");
    expect(screen.getByRole("button", { name: "Test: Lager-Webhook" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /New contact point/ }).getAttribute("href")).toBe(
      "/alerting/contact-points/new",
    );
  });

  it("shows editors the list to read, with a note and without actions", async () => {
    open("/alerting/contact-points", "editor", (s) => {
      s.areas.alerting.contactPoints = [mail()];
    });
    expect(await screen.findByText("Bereitschaft Lager")).toBeTruthy();
    expect(screen.getByText(t("alerting.contactPage.readOnly"))).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Last delivery" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Test: / })).toBeNull();
    expect(screen.queryByRole("link", { name: /New contact point/ })).toBeNull();
  });

  it("offers the first contact point when there is none", async () => {
    open("/alerting/contact-points", "admin");
    expect(await screen.findByText(t("alerting.contact.empty"))).toBeTruthy();
    expect(screen.getByText(t("alerting.contactPage.emptyText"))).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /New contact point/ })).toHaveLength(2);
  });

  it("adds a contact point on its own page, tests it before saving, then opens it", async () => {
    const { user, server, location } = open("/alerting/contact-points/new?kind=webhook", "admin");
    const bar = await screen.findByRole("region", { name: "Save" });
    expect(screen.getByRole("radio", { name: "Webhook" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    // The mistake stands at its field.
    await user.click(within(bar).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(t("alerting.contact.nameRequired"))).toBeTruthy();
    await user.type(screen.getByLabelText("Name"), "Lager-Webhook");
    await user.type(screen.getByLabelText("URL"), "https://hooks.lager.test/kalzit");
    // A test sends the form as it stands, before anything is saved (D14).
    await user.click(screen.getByRole("button", { name: t("alerting.contactPage.runTest") }));
    expect(await screen.findByText(/Nothing is saved yet\./)).toBeTruthy();
    expect(server.areas.alerting.contactFormTests).toEqual([
      expect.objectContaining({
        contactPointId: null,
        contactPoint: expect.objectContaining({ url: "https://hooks.lager.test/kalzit" }),
      }),
    ]);
    expect(server.areas.alerting.contactPoints).toHaveLength(0);
    expect(screen.getByRole("button", { name: t("alerting.contactPage.again") })).toBeTruthy();
    await user.click(within(bar).getByRole("button", { name: "Save" }));
    const secret = await screen.findByRole("dialog", { name: "Secret of “Lager-Webhook”" });
    await user.click(within(secret).getByRole("button", { name: "I have stored it" }));
    await waitFor(() => expect(location().pathname).toMatch(/^\/alerting\/contact-points\/cp/));
    expect(server.areas.alerting.contactPoints).toHaveLength(1);
    expect(await screen.findByText(t("alerting.contactPage.kindFixed"))).toBeTruthy();
  });

  it("names the changes in the bar and asks before leaving with them", async () => {
    const { user, server } = open("/alerting/contact-points/cp1", "admin", (s) => {
      s.areas.alerting.contactPoints = [mail()];
    });
    const name = await screen.findByLabelText("Name");
    expect(screen.queryByRole("region", { name: "Save" })).toBeNull();
    await user.type(name, " Nord");
    const bar = await screen.findByRole("region", { name: "Save" });
    expect(within(bar).getByText("1 unsaved change: Name.")).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Contact points" }));
    const ask = await screen.findByRole("dialog", { name: t("dashboards.leave.title") });
    expect(within(ask).getByText(t("common.leave.lostOne"))).toBeTruthy();
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    await user.click(within(bar).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(server.areas.alerting.contactPoints[0]?.name).toBe("Bereitschaft Lager Nord"),
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: "Save" })).toBeNull());
  });

  it("shows editors a contact point to read", async () => {
    open("/alerting/contact-points/cp1", "editor", (s) => {
      s.areas.alerting.contactPoints = [mail()];
    });
    expect(await screen.findByText(t("alerting.contactPage.readOnly"))).toBeTruthy();
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(screen.getByText("2 recipients · German")).toBeTruthy();
  });

  it("says when a contact point is gone and leads back to the list", async () => {
    open("/alerting/contact-points/nope", "admin", (s) => {
      s.areas.alerting.contactPoints = [mail()];
    });
    expect(await screen.findByText(t("alerting.contactPage.gone"))).toBeTruthy();
    expect(
      screen.getByRole("link", { name: t("alerting.contactPage.toList") }).getAttribute("href"),
    ).toBe("/alerting/contact-points");
  });

  it("keeps the dialog and leads the new addresses back without the switch", async () => {
    overrideSwitch("alerting", false);
    const { user, location } = open("/alerting/contact-points/new", "admin");
    await waitFor(() => expect(location().pathname).toBe("/alerting/contact-points"));
    await user.click(await screen.findByRole("button", { name: "Contact point" }));
    expect(await screen.findByRole("dialog", { name: "New contact point" })).toBeTruthy();
  });
});
