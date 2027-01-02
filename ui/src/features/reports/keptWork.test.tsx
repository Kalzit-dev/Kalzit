import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { failWhile } from "../../test/failWhile";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { emptyModel } from "../dashboards/model";
import { addDashboard } from "../dashboards/test/fakeDashboards";
import type { Report } from "./api";
import { draftFromReport, inputOf, needsDashboard } from "./model";
import { keepDraft, keptDraft } from "./reportPage";
import { FAKE_REPORTS_ON, fakeReport } from "./test/fakeReports";

/**
 * A report's unsaved changes stay with the version they were made on, and its stored values stay
 * what they are, whatever is read or saved beside them (bug hunt 0.9.2; the ids are those of its
 * findings).
 */

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

const ONE = "/api/orgs/o1/reports/r1";

function open(patch: Partial<Report> = {}, before?: () => void, path = "/reports/r1") {
  const server = installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "MouseWerk", role: "editor" }],
    },
  });
  const reports = server.areas.reports;
  reports.status = { ...FAKE_REPORTS_ON };
  reports.reports = [fakeReport("r1", patch)];
  const model = emptyModel("Verkauf Überblick");
  model.variables.push({
    name: "gebiet",
    type: "custom",
    multi: true,
    options: ["Nord", "West", "Berlin, Mitte"],
  });
  addDashboard(server.areas.dashboards, "d1", model);
  before?.();
  const stored = () => reports.reports[0] as Report;
  /** Someone else saves the report. */
  const colleague = (change: Partial<Report>) => {
    reports.reports = [{ ...stored(), ...change, version: stored().version + 1 }];
  };
  const shown = renderApp(path);
  /** What a reconnect does: everything on screen is read again. */
  const readAgain = () =>
    act(async () => {
      await shown.app.queryClient.refetchQueries({ queryKey: ["reports"], type: "active" });
    });
  return { server, stored, colleague, readAgain, ...shown };
}

const description = () => screen.findByLabelText<HTMLInputElement>(t("reports.description"));
const area = () => screen.findByLabelText<HTMLInputElement>("gebiet");
const save = async () =>
  within(await screen.findByRole("region", { name: t("common.saveBar.label") })).getByRole(
    "button",
    { name: t("common.saveBar.save") },
  );
const tab = (key: "settings" | "runs") =>
  within(screen.getByRole("navigation", { name: t("reports.tabs") })).getByRole("link", {
    name: t(`reports.tab.${key}`),
  });

beforeEach(() => keepDraft("r1", null));
afterEach(() => {
  keepDraft("r1", null);
  window.localStorage.clear();
});

describe("a report's unsaved changes", () => {
  it("kept across its tabs do not overwrite a colleague's save (ALERTS-40)", async () => {
    const { user, stored, colleague, readAgain, server } = open();
    await user.type(await description(), "mein Text");
    await user.click(tab("runs"));
    await waitFor(() => expect(screen.queryByLabelText(t("reports.description"))).toBeNull());
    colleague({ name: "Von Grace" });
    await readAgain();
    await user.click(tab("settings"));
    expect((await description()).value).toBe("mein Text");
    expect(await screen.findByText(t("reports.editor.conflict"))).toBeTruthy();
    await user.click(await save());
    await waitFor(() => expect(server.areas.reports.saved).toEqual([]));
    expect(stored().name).toBe("Von Grace");
    await user.click(screen.getByRole("button", { name: t("reports.conflictLoad") }));
    await waitFor(async () => expect((await description()).value).toBe(""));
    await user.type(await description(), "danach");
    await user.click(await save());
    await waitFor(() =>
      expect(stored()).toMatchObject({ name: "Von Grace", description: "danach" }),
    );
  });

  it("stay when it is read again, and a pause in between is no conflict", async () => {
    const { user, stored, colleague, readAgain } = open();
    await user.type(await description(), "mein Text");
    colleague({ paused: true });
    await readAgain();
    expect((await description()).value).toBe("mein Text");
    expect(screen.queryByText(t("reports.editor.conflict"))).toBeNull();
    await user.click(await save());
    await waitFor(() => expect(stored().description).toBe("mein Text"));
    expect(stored().paused).toBe(true);
  });

  it("typed while it is saved stay (ALERTS-43)", async () => {
    const { user, server, stored } = open();
    await user.type(await screen.findByLabelText("Name"), " neu");
    const answer = server.holdNext(ONE);
    await user.click(await save());
    await user.type(await description(), "beim Speichern");
    answer();
    await waitFor(() => expect(stored().name).toBe("Wochenbericht Vertrieb neu"));
    expect(
      await screen.findByText(t("common.saveBar.one", { fields: t("reports.description") })),
    ).toBeTruthy();
    expect((await description()).value).toBe("beim Speichern");
    await waitFor(async () => expect((await save()).getAttribute("aria-busy")).not.toBe("true"));
    await user.click(await save());
    await waitFor(() => expect(stored().description).toBe("beim Speichern"));
  });
});

describe("a report saved while another tab is open", () => {
  /** Saves a new name; the answer waits while the person is on "Runs". */
  async function savedFromRuns() {
    const shown = open();
    const { user, server } = shown;
    await user.type(await screen.findByLabelText("Name"), " neu");
    const answer = server.holdNext(ONE);
    await user.click(await save());
    await user.click(tab("runs"));
    await waitFor(() => expect(screen.queryByLabelText(t("reports.description"))).toBeNull());
    return { ...shown, answer };
  }

  async function nothingLeft() {
    await waitFor(async () =>
      expect((await screen.findByLabelText<HTMLInputElement>("Name")).value).toBe(
        "Wochenbericht Vertrieb neu",
      ),
    );
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull(),
    );
    expect(screen.queryByText(t("reports.editor.conflict"))).toBeNull();
  }

  it("has no unsaved changes left, and its save is the person's own", async () => {
    const { user, stored, answer, app } = await savedFromRuns();
    answer();
    await waitFor(() => expect(stored().version).toBe(2));
    await waitFor(() => expect(keptDraft("r1")).toBeUndefined());
    await user.click(tab("settings"));
    await nothingLeft();
    expect(app.router.state.location.pathname).toBe("/reports/r1");
  });

  it("is no conflict either when the person is back before the answer", async () => {
    const { user, stored, answer } = await savedFromRuns();
    await user.click(tab("settings"));
    await description();
    answer();
    await waitFor(() => expect(stored().version).toBe(2));
    await nothingLeft();
  });

  it("takes what was typed during its creation along to its page", async () => {
    const { user, server, app } = open({}, undefined, "/reports/new?copy=r1");
    await waitFor(async () =>
      expect((await screen.findByLabelText<HTMLInputElement>("Name")).value).not.toBe(""),
    );
    const answer = server.holdNext("/api/orgs/o1/reports");
    await user.click(await screen.findByRole("button", { name: t("reports.editor.create") }));
    await user.type(await description(), "beim Anlegen");
    answer();
    const made = () => server.areas.reports.reports.find((report) => report.id !== "r1");
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe(`/reports/${made()?.id}`),
    );
    expect((await description()).value).toBe("beim Anlegen");
    await user.click(await save());
    await waitFor(() => expect(made()?.description).toBe("beim Anlegen"));
    expect(server.areas.reports.reports).toHaveLength(2);
  });
});

describe("a report's fixed values", () => {
  it("stay several when the dashboard did not load (ALERTS-41)", async () => {
    const { user, stored } = open({ variables: { gebiet: ["Nord", "West"] } }, () => {
      failWhile(/\/dashboards\/d1$/);
    });
    await user.type(await description(), "zwei");
    await user.click(await save());
    await waitFor(() => expect(stored().description).toBe("zwei"));
    expect(stored().variables).toEqual({ gebiet: ["Nord", "West"] });
  });

  it("with a comma stay one value, also beside a new one (ALERTS-42)", async () => {
    const { user, stored } = open({ variables: { gebiet: ["Berlin, Mitte"] } });
    await waitFor(async () => expect((await area()).value).toBe("Berlin, Mitte"));
    await user.type(await description(), "eins");
    await user.click(await save());
    await waitFor(() => expect(stored().description).toBe("eins"));
    expect(stored().variables).toEqual({ gebiet: ["Berlin, Mitte"] });
    await user.type(await area(), ", Nord");
    await waitFor(async () => expect((await save()).getAttribute("aria-busy")).not.toBe("true"));
    await user.click(await save());
    await waitFor(() => expect(stored().variables).toEqual({ gebiet: ["Berlin, Mitte", "Nord"] }));
  });

  it("typed by hand wait for the dashboard, which knows how many a variable takes", () => {
    const report = fakeReport("r1", { variables: { gebiet: ["Nord", "West"], jahr: 2026 } });
    const draft = draftFromReport(report);
    expect(needsDashboard(draft, report)).toBe(false);
    expect(inputOf(draft, new Map(), 1, report).variables).toEqual(report.variables);
    const typed = { ...draft, variables: { ...draft.variables, gebiet: "Nord" } };
    expect(needsDashboard(typed, report)).toBe(true);
    expect(needsDashboard({ ...draft, variables: { gebiet: " ", jahr: "2026" } }, report)).toBe(
      false,
    );
    // Of another dashboard, the same text says nothing about the stored values.
    expect(needsDashboard({ ...draft, dashboardId: "d2" }, report)).toBe(true);
    const choices = new Map([["gebiet", ["Berlin, Mitte", "Berlin"]]]);
    const list = (text: string) =>
      inputOf({ ...draft, variables: { gebiet: text } }, choices, 1, report).variables?.gebiet;
    expect(list("Berlin, Mitte ,Nord,, Berlin")).toEqual(["Berlin, Mitte", "Nord", "Berlin"]);
    expect(list("Berlin, Mitten")).toEqual(["Berlin", "Mitten"]);
  });
});
