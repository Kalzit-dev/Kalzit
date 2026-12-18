import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { overrideSwitch } from "../../lib/switches";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { contentLine, hasListProblem, problemText } from "./ReportList";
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

beforeEach(() => overrideSwitch("reports", true));
afterEach(() => window.localStorage.clear());

describe("the rebuilt list of reports (board Redesign089, frame 3)", () => {
  it("says a report's content, its problem and the step that helps in its row", () => {
    const report = fakeReport("r1", {
      panelIds: ["p1", "p2", "p3", "p4"],
      formats: ["pdf", "csv"],
      ownerId: "u7",
      ownerName: "Jonas Weber",
      lastRun: fakeRun("x1", {
        status: "failed",
        error: { code: "reports.attachment_too_large", message: "" },
      }),
    });
    expect(contentLine(t, report, "u1")).toBe(
      "Verkauf Überblick · 4 panels · PDF and CSV · by Jonas Weber",
    );
    expect(contentLine(t, fakeReport("r2"), "u1")).toBe(
      "Verkauf Überblick · whole dashboard · PDF · by you",
    );
    expect(problemText(t, report)).toBe(t("reports.reason.attachment_too_large"));
    const partial = fakeReport("r3", {
      lastRun: fakeRun("x2", { status: "partial", recipients: 12, sent: 11, skippedRecipients: 1 }),
    });
    expect(problemText(t, partial)).toBe("11 of 12 delivered, 1 skipped.");
    // "With problems" now counts a run that went through only in part.
    expect(hasListProblem(partial)).toBe(true);
    expect(hasListProblem(fakeReport("r4", { lastRun: fakeRun("x3") }))).toBe(false);
    expect(problemText(t, fakeReport("r5", { lastRun: fakeRun("x4") }))).toBeNull();
  });

  it("has five columns, the state as a word by the name and the reason in the row", async () => {
    const { user } = open("/reports", "editor", (s) => {
      s.areas.reports.reports = [
        fakeReport("r1", { lastRun: fakeRun("x1") }),
        fakeReport("r2", {
          name: "Monatsabschluss",
          ownerId: "u7",
          ownerName: "Tim Berger",
          nextRunAt: null,
          suspended: { code: "reports.creator_no_dashboard", message: "", since: 0 },
        }),
        fakeReport("r3", { name: "Kühlhaus Nachtwerte", paused: true, nextRunAt: null }),
        fakeReport("r4", {
          name: "Tagesbericht",
          lastRun: fakeRun("x2", {
            status: "partial",
            recipients: 12,
            sent: 11,
            skippedRecipients: 1,
          }),
        }),
      ];
    });
    const table = await screen.findByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Name", "Schedule", "Recipients", "Next run", "Last run", "Actions"]);
    const suspended = screen.getByRole("link", { name: "Monatsabschluss" }).closest("tr");
    if (suspended === null) throw new Error("no row");
    expect(within(suspended).getByText("suspended")).toBeTruthy();
    expect(
      within(suspended).getByText(
        `${t("reports.reason.creator_no_dashboard")} ${t("reports.list.resumes")}`,
        { exact: false },
      ),
    ).toBeTruthy();
    expect(
      within(suspended).getByRole("link", { name: "Duplicate with your rights" }),
    ).toBeTruthy();
    const paused = screen.getByRole("link", { name: "Kühlhaus Nachtwerte" }).closest("tr");
    expect(within(paused as HTMLElement).getByText("paused")).toBeTruthy();

    await user.click(screen.getByRole("radio", { name: /With problems/ }));
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Wochenbericht Vertrieb" })).toBeNull(),
    );
    expect(screen.getByRole("link", { name: "Tagesbericht" })).toBeTruthy();
    expect(screen.getByText("11 of 12 delivered, 1 skipped.")).toBeTruthy();
  });

  it("starts empty with the first step", async () => {
    open("/reports", "editor");
    expect(await screen.findByRole("heading", { name: t("reports.empty.title") })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("says when the list could not be loaded, that reports run anyway, and tries again", async () => {
    const { user } = open("/reports", "editor", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.failNext("/api/orgs/o1/reports?limit=200", 503, "unavailable", "GET");
    });
    expect(await screen.findByRole("heading", { name: t("reports.list.loadFailed") })).toBeTruthy();
    expect(screen.getByText(t("reports.list.keepRunning"), { exact: false })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(await screen.findByRole("link", { name: "Wochenbericht Vertrieb" })).toBeTruthy();
  });
});
