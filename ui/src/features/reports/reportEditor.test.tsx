import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "../../i18n/i18n";
import { setTimeZone } from "../../lib/timeSettings";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { holdBack } from "../../test/holdBack";
import { renderApp } from "../../test/renderApp";
import { pickOption } from "../../test/select";
import { MAX_PAGE_SIZE } from "../admin/api";
import { emptyModel } from "../dashboards/model";
import { addDashboard } from "../dashboards/test/fakeDashboards";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { changedParts, draftFromReport, inputOf } from "./model";
import { keepDraft } from "./reportPage";
import { FAKE_REPORTS_ON, fakeReport, fakeRun } from "./test/fakeReports";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

function open(
  path: string,
  role: string,
  setup?: (s: ReturnType<typeof installFakeServer>) => void,
) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "MouseWerk", role }] },
  });
  server.areas.reports.status = { ...FAKE_REPORTS_ON };
  setup?.(server);
  return { server, ...renderApp(path) };
}

function addSales(server: ReturnType<typeof installFakeServer>) {
  const model = emptyModel("Verkauf Überblick");
  model.panels.push({
    id: "p1",
    type: "stat",
    title: "Umsatz heute",
    grid: { x: 0, y: 0, w: 12, h: 8 },
    targets: [{ refId: "A", datasourceId: PG_ID, query: { sql: "SELECT 1 AS v" } }],
    transformations: [],
    options: {},
    fieldConfig: {},
  });
  addDashboard(server.areas.dashboards, "d1", model);
}

// A draft a test leaves unsaved is kept for the next page of the same report.
beforeEach(() => {
  for (const id of ["new", "r1"]) keepDraft(id, null);
});
afterEach(() => window.localStorage.clear());

describe("what the save bar counts as a change", () => {
  it("names the changed parts in the form's order, and nothing for trimmed text", () => {
    const initial = draftFromReport(fakeReport("r1"));
    expect(changedParts(initial, initial)).toEqual([]);
    expect(changedParts(initial, { ...initial, name: ` ${initial.name} ` })).toEqual([]);
    expect(
      changedParts(initial, {
        ...initial,
        recipients: [],
        range: "now-24h|now",
        weekdays: ["mon"],
      }),
    ).toEqual(["range", "recipients"]);
    expect(changedParts(initial, { ...initial, weekdays: ["mon", "fri"], format: "csv" })).toEqual([
      "schedule",
      "format",
    ]);
    expect(changedParts(initial, { ...initial, csvOneFile: true })).toEqual(["format"]);
  });

  it("sends one CSV file for all queries only with the CSV format", () => {
    const draft = draftFromReport(fakeReport("r1", { formats: ["pdf", "csv"], csvOneFile: true }));
    expect(inputOf(draft).csvOneFile).toBe(true);
    expect("csvOneFile" in inputOf({ ...draft, format: "pdf" })).toBe(false);
    expect("csvOneFile" in inputOf({ ...draft, csvOneFile: false })).toBe(false);
  });
});

describe("the rebuilt report editor (board Redesign089, frames 4, 5 and 8)", () => {
  it("holds the room of what names the dashboard until the dashboard's name is known", async () => {
    let names = { answer: (_status?: number) => {} };
    open("/reports/new?dashboard=d1", "editor", (s) => {
      addSales(s);
      names = holdBack(/\/dashboards(\/d1)?(\?|$)/);
    });
    const note = await screen.findByText(/Everyone must be able to read/);
    expect(note.getAttribute("aria-hidden")).toBe("true");
    // Nor does the summary say that no dashboard is chosen.
    const summary = () => document.querySelector(".report-editor__sentence");
    expect(summary()?.getAttribute("aria-hidden")).toBe("true");
    names.answer();
    expect(await screen.findByText(/read “Verkauf Überblick”/)).toBeTruthy();
    await waitFor(() => expect(summary()?.getAttribute("aria-hidden")).toBeNull());
    expect(summary()?.textContent).toMatch(/Verkauf Überblick/);
  });

  it("says the summary once the dashboard's own range is known, not with the name alone", async () => {
    let one = { answer: (_status?: number) => {} };
    open("/reports/new?dashboard=d1", "editor", (s) => {
      addSales(s);
      one = holdBack(/\/dashboards\/d1(\?|$)/);
    });
    // The list answered and names the dashboard; its range is still on its way.
    expect(await screen.findByText(/read “Verkauf Überblick”/)).toBeTruthy();
    const summary = () => document.querySelector(".report-editor__sentence");
    expect(summary()?.getAttribute("aria-hidden")).toBe("true");
    one.answer();
    await waitFor(() => expect(summary()?.getAttribute("aria-hidden")).toBeNull());
    expect(summary()?.textContent).toMatch(/Verkauf Überblick.*in the dashboard: /);
  });

  it("builds a new report as one form, says it as a sentence and creates it from the bar", async () => {
    // A new report starts in the person's time zone (the browser's when they chose none); the
    // test chooses one, already in effect when the page opens and kept by the preferences the
    // app loads, so the sentence below reads the same on every machine.
    setTimeZone("Europe/Berlin");
    const { user, server, location } = open("/reports/new", "editor", (s) => {
      addSales(s);
      s.state.preferences.timeZone = "Europe/Berlin";
    });
    // A new report has no tabs; the bar stands from the start with its own word.
    const bar = await screen.findByRole("region", { name: t("common.saveBar.label") });
    expect(within(bar).getByRole("button", { name: t("reports.editor.create") })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: t("reports.tabs") })).toBeNull();
    for (const title of [
      t("reports.editor.general"),
      t("reports.step.content"),
      t("reports.step.range"),
      t("reports.col.schedule"),
      t("reports.col.recipients"),
      t("reports.editor.formatMail"),
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: title })).toBeTruthy();
    }

    // Saving with gaps names them above the form, each a way to its field.
    await user.click(within(bar).getByRole("button", { name: t("reports.editor.create") }));
    expect(await screen.findByText(t("reports.editor.missingMany", { count: 3 }))).toBeTruthy();
    await user.click(screen.getByRole("button", { name: t("reports.name") }));
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    expect(server.areas.reports.saved).toEqual([]);

    await user.type(screen.getByLabelText("Name"), "Wochenbericht Vertrieb");
    await pickOption(user, screen.getByLabelText("Dashboard"), "Verkauf Überblick");
    await user.click(screen.getByRole("radio", { name: "Daily" }));
    await user.type(screen.getByLabelText(t("reports.recipients.add")), "Grace Hopper{Enter}");
    const side = screen.getByRole("complementary", { name: t("reports.editor.arrives") });
    expect(side.textContent).toContain(
      "Every day at 07:00 (Europe/Berlin), “Verkauf Überblick” goes out as PDF to 1 recipient",
    );
    await user.click(within(bar).getByRole("button", { name: t("reports.editor.create") }));
    await waitFor(() => expect(location().pathname).toBe("/reports/report-1"));
    expect(server.areas.reports.saved[0]).toMatchObject({ name: "Wochenbericht Vertrieb" });
  });

  it("shows the bar only with changes, names them, and discards them", async () => {
    const { user } = open("/reports/r1", "editor", (s) => {
      addSales(s);
      s.areas.reports.reports = [fakeReport("r1")];
    });
    const name = await screen.findByLabelText("Name");
    expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull();
    await user.type(name, " neu");
    const bar = screen.getByRole("region", { name: t("common.saveBar.label") });
    expect(bar.textContent).toContain("1 unsaved change: Name.");
    await user.click(within(bar).getByRole("button", { name: t("common.saveBar.discard") }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "Wochenbericht Vertrieb",
    );
    expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull();
    // The header holds what acts at once: send now and the menu with the rest.
    expect(screen.getByRole("button", { name: t("reports.menu.send") })).toBeTruthy();
    expect(screen.getByRole("button", { name: t("reports.editor.more") })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: t("reports.tabs") })).toBeTruthy();
  });

  it("says in the header why a report does not run, and that its last run failed", async () => {
    open("/reports/r1", "editor", (s) => {
      addSales(s);
      s.areas.reports.reports = [
        fakeReport("r1", {
          suspended: {
            code: "reports.creator_no_export",
            message: "",
            since: Date.UTC(2026, 11, 10),
          },
        }),
        fakeReport("r2"),
      ];
    });
    expect(
      await screen.findByText(
        new RegExp(t("reports.reason.creator_no_export").replace(/[.:]/g, ".")),
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: t("reports.editor.onlyPdf") })).toBeTruthy();
  });

  it("offers to take over someone else's suspended report in its notice, next to the copy", async () => {
    const { server, user } = open("/reports/r1", "editor", (s) => {
      addSales(s);
      s.areas.reports.reports = [
        fakeReport("r1", {
          ownerId: "u2",
          ownerName: "Tim Berger",
          suspended: { code: "reports.creator_no_dashboard", message: "", since: 0 },
        }),
      ];
    });
    expect(
      await screen.findByText(t("reports.editor.takeoverRuns"), { exact: false }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: t("reports.list.copy") })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: t("reports.takeover.action") }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: t("reports.takeover.confirm") }));
    expect(
      await screen.findByText(t("reports.takeover.done", { name: "Wochenbericht Vertrieb" })),
    ).toBeTruthy();
    expect(server.areas.reports.takenOver).toEqual([{ id: "r1", version: 1 }]);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: t("reports.takeover.action") })).toBeNull(),
    );
  });

  it("opens the copy of a suspended report paused, and says that the original stays", async () => {
    const { user, server, location } = open("/reports/new?copy=r1", "editor", (s) => {
      addSales(s);
      s.areas.reports.reports = [
        fakeReport("r1", {
          ownerId: "u2",
          ownerName: "Ada Lovelace",
          suspended: {
            code: "reports.creator_no_dashboard",
            message: "",
            since: Date.UTC(2026, 11, 10),
          },
        }),
      ];
    });
    expect(
      await screen.findByText(t("reports.editor.copyPaused", { name: "Wochenbericht Vertrieb" })),
    ).toBeTruthy();
    const original = screen.getByRole("link", { name: t("reports.editor.copyOriginal") });
    expect(original.getAttribute("href")).toBe("/reports/r1");
    const bar = screen.getByRole("region", { name: t("common.saveBar.label") });
    await user.click(within(bar).getByRole("button", { name: t("reports.editor.create") }));
    await waitFor(() => expect(location().pathname).toBe("/reports/report-1"));
    expect(server.areas.reports.saved[0]).toMatchObject({ paused: true });
  });

  it("opens the copy of a running report as it is, without the note", async () => {
    const { user, server, location } = open("/reports/new?copy=r1", "editor", (s) => {
      addSales(s);
      s.areas.reports.reports = [fakeReport("r1")];
    });
    const bar = await screen.findByRole("region", { name: t("common.saveBar.label") });
    expect(screen.queryByText(t("reports.editor.copyOriginal"))).toBeNull();
    await user.click(within(bar).getByRole("button", { name: t("reports.editor.create") }));
    await waitFor(() => expect(location().pathname).toBe("/reports/report-1"));
    expect(server.areas.reports.saved[0]).toMatchObject({ paused: false });
  });

  it("says once on the page why Send now is off without a mail server", async () => {
    open("/reports/r1", "editor", (s) => {
      addSales(s);
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.status = { ...FAKE_REPORTS_ON, mailConfigured: false };
    });
    const send = await screen.findByRole("button", { name: t("reports.menu.send") });
    expect(send.getAttribute("aria-disabled")).toBe("true");
    // The frame's banner says it on the page; the button's description repeats it only for
    // screen readers, hidden, so the page never shows the reason twice.
    expect(screen.getAllByText(t("reports.noMail.title"))).toHaveLength(1);
    const why = screen.getByText(t("reports.reason.mail_not_configured"));
    expect(why.hidden).toBe(true);
    expect(send.getAttribute("aria-describedby")).toBe(why.id);
  });

  it("points to the runs after a failed run", async () => {
    open("/reports/r1", "editor", (s) => {
      addSales(s);
      s.areas.reports.reports = [
        fakeReport("r1", {
          lastRun: fakeRun("x1", {
            status: "failed",
            error: { code: "reports.attachment_too_large", message: "" },
          }),
        }),
      ];
    });
    expect(
      await screen.findByText(
        t("reports.editor.lastFailed", { reason: t("reports.reason.attachment_too_large") }),
      ),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: t("reports.list.viewRun") })).toBeTruthy();
  });
});

describe("saving while an entered name waits for the members (#1068)", () => {
  const MEMBERS = `/api/orgs/o1/members?picker=true&limit=${MAX_PAGE_SIZE}`;
  const add = () => screen.getByLabelText<HTMLInputElement>(t("reports.recipients.add"));
  const create = () => screen.getByRole("button", { name: t("reports.editor.create") });

  afterEach(() => vi.useRealTimers());

  /** A new report with an outside address on its list and "Grace Hopper" waiting, then Save. */
  async function saveWhileWaiting(name = "Grace Hopper", fails = false) {
    let release = () => {};
    const opened = open("/reports/new?dashboard=d1", "editor", (s) => {
      addSales(s);
      s.areas.reports.status = { ...FAKE_REPORTS_ON, allowExternalRecipients: true };
      release = s.holdNext(MEMBERS);
      if (fails) s.failNext(MEMBERS, 500, "internal");
    });
    const { user, server } = opened;
    await user.type(await screen.findByLabelText("Name"), "Wochenbericht");
    await screen.findByText(t("reports.recipients.external"), { exact: false });
    await user.type(add(), "einkauf@krause.test{Enter}");
    await user.type(add(), `${name}{Enter}`);
    expect(screen.getByRole("button", { name: "Remove einkauf@krause.test" })).toBeTruthy();
    await user.click(create());
    // Busy, and nothing is sent without the person.
    expect(create().getAttribute("aria-busy")).toBe("true");
    expect(server.areas.reports.saved).toEqual([]);
    return { ...opened, release };
  }

  it("saves with the person once the members are there", async () => {
    const { release, server, location } = await saveWhileWaiting();
    release();
    await waitFor(() => expect(location().pathname).toBe("/reports/report-1"));
    expect(server.areas.reports.saved).toHaveLength(1);
    expect(server.areas.reports.saved[0]).toMatchObject({
      recipients: [{ email: "einkauf@krause.test" }, { userId: "u2" }],
    });
  });

  it("stops at the field when the text is no member, also at the next Save", async () => {
    const { release, server, user } = await saveWhileWaiting("nobody");
    release();
    expect(await screen.findByText(t("reports.reason.recipient_email_invalid"))).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(add()));
    expect(add().value).toBe("nobody");
    await user.click(create());
    expect(document.activeElement).toBe(add());
    expect(server.areas.reports.saved).toEqual([]);
    // Taken out of the field, the report saves without it.
    await user.clear(add());
    await user.click(create());
    await waitFor(() => expect(server.areas.reports.saved).toHaveLength(1));
  });

  it("stops and says that the members did not load, and Add reads them again", async () => {
    const { release, server, user } = await saveWhileWaiting("Grace Hopper", true);
    release();
    expect(await screen.findByText(t("reports.recipients.membersFailed"))).toBeTruthy();
    expect(screen.queryByText(t("reports.reason.recipient_email_invalid"))).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(add()));
    expect(add().value).toBe("Grace Hopper");
    expect(server.areas.reports.saved).toEqual([]);
    await user.click(screen.getByRole("button", { name: t("reports.recipients.addButton") }));
    expect(await screen.findByRole("button", { name: "Remove Grace Hopper" })).toBeTruthy();
  });

  it("gives up calmly when the members never come, and keeps the name waiting", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { release, server } = await saveWhileWaiting();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(await screen.findByText(t("reports.recipients.membersLate"))).toBeTruthy();
    expect(create().getAttribute("aria-busy")).not.toBe("true");
    expect(document.activeElement).toBe(add());
    expect(add().value).toBe("Grace Hopper");
    expect(server.areas.reports.saved).toEqual([]);
    // Late, they still add the person; the report waits for the next Save.
    release();
    expect(await screen.findByRole("button", { name: "Remove Grace Hopper" })).toBeTruthy();
    expect(screen.queryByText(t("reports.recipients.membersLate"))).toBeNull();
    expect(server.areas.reports.saved).toEqual([]);
  });

  it("does not save on its own once something else is typed", async () => {
    const { release, server, user } = await saveWhileWaiting();
    await user.type(add(), "s");
    expect(create().getAttribute("aria-busy")).not.toBe("true");
    release();
    await waitFor(() => expect(document.querySelectorAll("datalist option")).toHaveLength(3));
    expect(add().value).toBe("Grace Hoppers");
    expect(server.areas.reports.saved).toEqual([]);
  });
  it("adds nobody to a report that is being saved", async () => {
    const { user, server, location } = open("/reports/new?dashboard=d1", "editor", addSales);
    await user.type(await screen.findByLabelText("Name"), "Wochenbericht");
    await user.type(add(), "Grace Hopper{Enter}");
    expect(await screen.findByRole("button", { name: "Remove Grace Hopper" })).toBeTruthy();
    const release = server.holdNext("/api/orgs/o1/reports");
    await user.click(create());
    await user.type(add(), "Ada Lovelace{Enter}");
    expect(add().value).toBe("Ada Lovelace");
    expect(screen.queryByRole("button", { name: "Remove Ada Lovelace" })).toBeNull();
    release();
    await waitFor(() => expect(location().pathname).toBe("/reports/report-1"));
    expect(server.areas.reports.saved[0]).toMatchObject({ recipients: [{ userId: "u2" }] });
  });
});
