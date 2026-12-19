import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { overrideSwitch } from "../../lib/switches";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { stubPhone } from "../../test/matchMedia";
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

describe("taking over a suspended report (board Redesign089, frame 8)", () => {
  const suspendedOf = (id: string, ownerId: string) =>
    fakeReport(id, {
      name: "Monatsabschluss",
      ownerId,
      ownerName: "Tim Berger",
      nextRunAt: null,
      recipients: [
        { userId: "u1", email: "ada@example.com", name: "Ada Lovelace", external: false },
        { userId: "u9", email: "ole@example.com", name: "Ole Gone", external: false },
      ],
      suspended: { code: "reports.creator_no_dashboard", message: "", since: 0 },
    });

  it("asks with what changes, takes it over on the version seen and says what was dropped", async () => {
    const { server, user } = open("/reports", "editor", (s) => {
      s.areas.reports.reports = [suspendedOf("r2", "u7")];
      s.areas.reports.takeoverRemoves = 1;
    });
    const row = (await screen.findByRole("link", { name: "Monatsabschluss" })).closest("tr");
    if (row === null) throw new Error("no row");
    // The copy stays as the second way.
    expect(within(row).getByRole("link", { name: t("reports.list.copy") })).toBeTruthy();
    await user.click(within(row).getByRole("button", { name: t("reports.takeover.action") }));
    const dialog = await screen.findByRole("dialog", {
      name: t("reports.takeover.title", { name: "Monatsabschluss" }),
    });
    for (const line of [
      t("reports.takeover.intro", { owner: "Tim Berger" }),
      t("reports.takeover.rights"),
      t("reports.takeover.runs"),
      t("reports.takeover.recipients"),
      t("reports.takeover.mail", { owner: "Tim Berger" }),
    ]) {
      expect(within(dialog).getByText(line)).toBeTruthy();
    }
    await user.click(within(dialog).getByRole("button", { name: t("reports.takeover.confirm") }));
    expect(
      await screen.findByText(
        t("reports.takeover.doneRemoved", { name: "Monatsabschluss", count: 1 }),
      ),
    ).toBeTruthy();
    expect(server.areas.reports.takenOver).toEqual([{ id: "r2", version: 1 }]);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: t("reports.takeover.action") })).toBeNull(),
    );
  });

  it("goes on with the report as it is now after someone changed it, so a second confirmation sends that version", async () => {
    const { server, user } = open("/reports", "editor", (s) => {
      s.areas.reports.reports = [suspendedOf("r2", "u7")];
      s.areas.reports.changeBeforeTakeover = true;
    });
    await user.click(await screen.findByRole("button", { name: t("reports.takeover.action") }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: t("reports.takeover.confirm") }));
    // The dialog stays, names the report as it is now and says what happened.
    expect(
      await screen.findByRole("dialog", {
        name: t("reports.takeover.title", { name: "Monatsabschluss (neu)" }),
      }),
    ).toBeTruthy();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: t("reports.takeover.confirm"),
      }),
    );
    expect(
      await screen.findByText(t("reports.takeover.done", { name: "Monatsabschluss (neu)" })),
    ).toBeTruthy();
    expect(server.areas.reports.takenOver).toEqual([
      { id: "r2", version: 1 },
      { id: "r2", version: 2 },
    ]);
  });

  it("shows a refusal in the dialog and changes nothing", async () => {
    const { server, user } = open("/reports", "editor", (s) => {
      s.areas.reports.reports = [suspendedOf("r2", "u7")];
      s.areas.reports.refuse = {
        status: 403,
        code: "forbidden",
        reason: "reports.takeover_no_export",
      };
    });
    await user.click(await screen.findByRole("button", { name: t("reports.takeover.action") }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: t("reports.takeover.confirm") }));
    expect(await within(dialog).findByText(t("reports.reason.takeover_no_export"))).toBeTruthy();
    expect(server.areas.reports.reports[0]?.ownerId).toBe("u7");
  });

  it.each([
    ["for a running report", "editor", "u7", true, false],
    ["to its creator", "editor", TEST_USER.id, true, true],
    ["by a server without it", "editor", "u7", false, true],
  ])("is not offered %s", async (_, role, ownerId, server, suspended) => {
    open("/reports", role, (s) => {
      s.areas.reports.reports = [
        suspended
          ? suspendedOf("r2", ownerId)
          : fakeReport("r2", { name: "Monatsabschluss", ownerId }),
      ];
      s.areas.reports.status = { ...FAKE_REPORTS_ON, takeover: server };
    });
    expect(await screen.findByRole("link", { name: "Monatsabschluss" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t("reports.takeover.action") })).toBeNull();
  });
});

describe("the list of reports on a phone (board Redesign089, frame 9)", () => {
  it("draws two lines a report, the problem or the next run as the third", async () => {
    stubPhone();
    open("/reports", "editor", (s) => {
      s.areas.reports.reports = [
        fakeReport("r1", { lastRun: fakeRun("x1") }),
        fakeReport("r3", { name: "Kühlhaus Nachtwerte", paused: true, nextRunAt: null }),
        fakeReport("r2", {
          name: "Monatsabschluss",
          ownerId: "u7",
          ownerName: "Tim Berger",
          nextRunAt: null,
          suspended: { code: "reports.creator_no_dashboard", message: "", since: 0 },
        }),
      ];
    });
    const list = await screen.findByRole("list", { name: t("reports.title") });
    expect(screen.queryByRole("table")).toBeNull();
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    const lines = (row: HTMLElement) =>
      [...(row.querySelector(".report-list__phone")?.children ?? [])].map(
        (line) => line.textContent,
      );
    const byName = (name: string) => {
      const row = rows.find((each) => within(each).queryByRole("link", { name }) !== null);
      if (row === undefined) throw new Error(name);
      return row;
    };
    const [first] = rows;
    if (first === undefined) throw new Error("no row");
    const weekly = lines(first);
    expect(weekly).toHaveLength(3);
    expect(weekly[2]).toMatch(new RegExp(`^${t("reports.col.next")} `));
    // Paused: the word by the name, no next run.
    expect(lines(byName("Kühlhaus Nachtwerte"))).toHaveLength(2);
    expect(lines(byName("Kühlhaus Nachtwerte"))[0]).toContain("paused");
    // Suspended: the reason as the third line.
    const suspended = lines(byName("Monatsabschluss"));
    expect(suspended[2]).toContain(
      t("reports.reason.creator_no_dashboard", { name: "Tim Berger" }),
    );
    expect(within(first).getByRole("button", { name: /Actions/ })).toBeTruthy();
  });
});
