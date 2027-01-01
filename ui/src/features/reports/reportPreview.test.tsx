import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "../../i18n/i18n";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { stubPhone } from "../../test/matchMedia";
import { renderApp } from "../../test/renderApp";
import { emptyModel } from "../dashboards/model";
import { addDashboard } from "../dashboards/test/fakeDashboards";
import { hasRunProblem } from "./ReportRunList";
import { FAKE_REPORTS_ON, fakeReport, fakeRun } from "./test/fakeReports";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

function open(path: string, setup?: (s: ReturnType<typeof installFakeServer>) => void) {
  const server = installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "MouseWerk", role: "editor" }],
    },
  });
  server.areas.reports.status = { ...FAKE_REPORTS_ON };
  addDashboard(server.areas.dashboards, "d1", emptyModel("Verkauf Überblick"));
  setup?.(server);
  return { server, ...renderApp(path) };
}

/** The server's address of the file, which a frame shows in every browser (FR-44). */
const ADDRESS = "/api/orgs/o1/reports/preview/f1";
const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
beforeEach(() => {
  URL.createObjectURL = () => "blob:kalzit-preview";
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => {
  window.localStorage.clear();
  URL.createObjectURL = urls.create;
  URL.revokeObjectURL = urls.revoke;
});

describe("a report's page without its report", () => {
  for (const path of ["/reports/r1", "/reports/r1/preview", "/reports/r1/runs"]) {
    it(`says that the server failed, not that the report is gone, and tries again: ${path}`, async () => {
      const { user } = open(path, (s) => {
        s.areas.reports.reports = [fakeReport("r1")];
        s.failNext("/api/orgs/o1/reports/r1", 503, "unavailable", "GET");
      });
      expect(await screen.findByRole("heading", { name: t("reports.loadFailed") })).toBeTruthy();
      expect(screen.queryByText(t("reports.notFound"))).toBeNull();
      await user.click(screen.getByRole("button", { name: t("common.retry") }));
      expect(await screen.findByRole("navigation", { name: t("reports.tabs") })).toBeTruthy();
    });
  }

  it("says that a report is gone, with nothing to try again", async () => {
    open("/reports/r9");
    expect(await screen.findByRole("heading", { name: t("reports.notFound") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t("common.retry") })).toBeNull();
  });
});

describe("the preview tab (board Redesign089, frame 6)", () => {
  it("draws the saved report on the page, with its file against the mail limit", async () => {
    const { server } = open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      // A server without the per-panel outcome and the test run (before 0.8.9).
      s.areas.reports.status = { ...FAKE_REPORTS_ON, panelOutcome: false, testRun: false };
    });
    await waitFor(() =>
      expect(document.querySelector("iframe")?.getAttribute("src")).toBe("blob:kalzit-preview"),
    );
    expect(screen.getByText("wochenbericht.pdf")).toBeTruthy();
    expect(screen.getByText(/Nothing was sent\./)).toBeTruthy();
    expect(server.areas.reports.previews[0]).toMatchObject({ dashboardId: "d1" });
    // The tabs of the report, the preview the current one.
    const tabs = screen.getByRole("navigation", { name: t("reports.tabs") });
    expect(
      within(tabs)
        .getByRole("link", { name: t("reports.preview") })
        .getAttribute("aria-current"),
    ).toBe("page");
    // Without the server's per-panel outcome and test run (D5, D6), neither shows.
    expect(screen.queryByText(t("reports.previewPage.contains"))).toBeNull();
    expect(screen.queryByRole("button", { name: t("reports.previewPage.testRun") })).toBeNull();
  });

  it("names what each panel comes to where the server offers the outcome (D5)", async () => {
    const { server } = open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.status = { ...FAKE_REPORTS_ON, panelOutcome: true };
      s.areas.reports.outcome = [
        {
          panelId: "p1",
          title: "Umsatz je Region",
          result: "included",
          pdf: true,
          csv: ["umsatz.csv"],
          reason: null,
        },
        {
          panelId: "p2",
          title: "Lieferpfade",
          result: "leftOut",
          pdf: true,
          csv: [],
          reason: { code: "reports.csv_needs_projection", message: "" },
        },
      ];
    });
    const contains = await screen.findByRole("heading", {
      name: t("reports.previewPage.contains"),
    });
    const card = contains.closest("section") ?? document.body;
    expect(
      within(card as HTMLElement).getByText(t("reports.previewPage.shown", { shown: 2, all: 2 })),
    ).toBeTruthy();
    expect(within(card as HTMLElement).getByText("Umsatz je Region")).toBeTruthy();
    expect(screen.getByText(/in the PDF · as CSV/)).toBeTruthy();
    expect(screen.getByText("wochenbericht.pdf")).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector("iframe")?.getAttribute("src")).toBe(ADDRESS),
    );
    expect(server.areas.reports.previews).toHaveLength(1);
  });

  it("says that all queries come in one CSV file, and draws the report so", async () => {
    const { server } = open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1", { formats: ["csv"], csvOneFile: true })];
    });
    expect(await screen.findByText(t("reports.previewPage.csvOneAtRun"))).toBeTruthy();
    expect(screen.queryByText(t("reports.previewPage.csvAtRun"))).toBeNull();
    await waitFor(() => expect(server.areas.reports.previews).toHaveLength(1));
    expect(server.areas.reports.previews[0]).toMatchObject({ csvOneFile: true });
  });

  it("shows the page's own copy when the server no longer keeps the file", async () => {
    const { server } = open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.previewGone = true;
    });
    await waitFor(() =>
      expect(document.querySelector("iframe")?.getAttribute("src")).toBe("blob:kalzit-preview"),
    );
    // Asked once, and nothing is drawn a second time.
    expect(server.calls.filter((call) => call.path.endsWith("/preview/f1"))).toHaveLength(1);
    expect(server.areas.reports.previews).toHaveLength(1);
    // "Öffnen" is the page's copy in any case: it lives as long as the page.
    expect(screen.getByRole("link", { name: t("reports.preview.open") }).getAttribute("href")).toBe(
      "blob:kalzit-preview",
    );
  });

  it("sends a test only to oneself, and says on the page when the dashboard is not readable (D6)", async () => {
    const { user } = open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.status = { ...FAKE_REPORTS_ON, testRun: true };
      s.areas.reports.testRefused = true;
    });
    const send = await screen.findByRole("button", { name: t("reports.previewPage.testRun") });
    expect(screen.getByText(t("reports.previewPage.testHint"))).toBeTruthy();
    await user.click(send);
    expect(
      await screen.findByText(
        new RegExp(
          t("reports.previewPage.testRefused", { dashboard: "Verkauf Überblick" }).replace(
            /[.*+?^${}()|[\]\\]/g,
            "\\$&",
          ),
        ),
      ),
    ).toBeTruthy();
  });

  it("offers the test and the note while the server still renders", async () => {
    let render = () => {};
    const { server, user } = open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.status = { ...FAKE_REPORTS_ON, testRun: true };
      s.areas.reports.testRefused = true;
      const rendered = new Promise<void>((resolve) => {
        render = resolve;
      });
      const answered = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        if (/\/reports\/preview/.test(String(input))) await rendered;
        return answered(input, init);
      });
    });
    const send = await screen.findByRole("button", { name: t("reports.previewPage.testRun") });
    expect(screen.getByText(t("reports.previewPage.note"))).toBeTruthy();
    expect(screen.queryByText("wochenbericht.pdf")).toBeNull();
    // The room of the file's buttons is held, but nothing can be opened yet.
    expect(screen.queryByRole("link", { name: t("reports.preview.open") })).toBeNull();
    await user.click(send);
    expect(
      await screen.findByText(new RegExp(t("reports.previewPage.testRefusedHint"))),
    ).toBeTruthy();
    expect(server.areas.reports.previews).toHaveLength(0);
    render();
    expect(await screen.findByText("wochenbericht.pdf")).toBeTruthy();
    expect(await screen.findByRole("link", { name: t("reports.preview.open") })).toBeTruthy();
  });

  it("keeps other refusals of a test out of that note: they come as an error (D6)", async () => {
    const { user } = open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.status = { ...FAKE_REPORTS_ON, testRun: true };
      s.areas.reports.testRefused = true;
      s.areas.reports.testRefusedReason = "reports.test_needs_person";
    });
    await user.click(await screen.findByRole("button", { name: t("reports.previewPage.testRun") }));
    expect(await screen.findByText(/server message for reports\.test_needs_person/)).toBeTruthy();
    expect(screen.queryByText(t("reports.previewPage.testRefusedHint"))).toBeNull();
  });

  it("says why the preview failed and offers to try again", async () => {
    open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.status = { ...FAKE_REPORTS_ON, enabled: false };
    });
    expect(
      await screen.findByText(
        t("reports.previewPage.failed", { reason: t("reports.reason.disabled") }),
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: t("common.retry") })).toBeTruthy();
  });

  it("keeps the last file when drawing it again fails", async () => {
    const { server, user } = open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
    });
    expect(await screen.findByRole("link", { name: t("reports.preview.open") })).toBeTruthy();
    server.areas.reports.status = { ...FAKE_REPORTS_ON, enabled: false };
    await user.click(screen.getByRole("button", { name: t("reports.previewPage.redraw") }));
    expect(
      await screen.findByText(
        t("reports.previewPage.failed", { reason: t("reports.reason.disabled") }),
      ),
    ).toBeTruthy();
    expect(screen.getByText("wochenbericht.pdf")).toBeTruthy();
    expect(screen.getByRole("link", { name: t("reports.preview.open") })).toBeTruthy();
    expect(screen.getByRole("button", { name: t("reports.preview.download") })).toBeTruthy();
  });

  it("says so above the frame where the browser has no PDF viewer", async () => {
    Object.defineProperty(navigator, "pdfViewerEnabled", { value: false, configurable: true });
    try {
      open("/reports/r1/preview", (s) => {
        s.areas.reports.reports = [fakeReport("r1")];
      });
      expect(await screen.findByText(t("reports.previewPage.noViewer"))).toBeTruthy();
      // The frame stays: a browser that draws the PDF anyway shows it.
      expect(document.querySelector("iframe")?.getAttribute("src")).toBe(ADDRESS);
      // The file can still be opened in a tab and downloaded.
      expect(screen.getByRole("link", { name: t("reports.preview.open") })).toBeTruthy();
    } finally {
      Reflect.deleteProperty(navigator, "pdfViewerEnabled");
    }
  });

  const APPLE = "Apple Computer, Inc.";
  for (const { browser, vendor, document: shown, says } of [
    { browser: "Safari that left it empty", vendor: APPLE, document: false, says: true },
    { browser: "Safari that shows it", vendor: APPLE, document: true, says: false },
    { browser: "Firefox, which gives no document", vendor: "", document: false, says: false },
    { browser: "Chromium", vendor: "Google Inc.", document: false, says: false },
  ]) {
    it(`${says ? "says that the PDF is missing" : "shows the PDF alone"}: ${browser}`, async () => {
      const name = vi.spyOn(navigator, "vendor", "get").mockReturnValue(vendor);
      try {
        open("/reports/r1/preview", (s) => {
          s.areas.reports.reports = [fakeReport("r1")];
        });
        const frame = await waitFor(() => {
          const found = window.document.querySelector("iframe");
          if (found === null) throw new Error("no frame yet");
          return found;
        });
        Object.defineProperty(frame, "contentDocument", { value: shown ? window.document : null });
        fireEvent.load(frame);
        expect(screen.queryByText(t("reports.previewPage.noViewer")) !== null).toBe(says);
        expect(window.document.querySelector("iframe")).toBe(frame);
        expect(screen.getByRole("link", { name: t("reports.preview.open") })).toBeTruthy();
        expect(screen.getByRole("button", { name: t("reports.preview.download") })).toBeTruthy();
      } finally {
        name.mockRestore();
      }
    });
  }

  it("draws a new report's form, chosen dashboard included, from its Preview button", async () => {
    const { user, server } = open("/reports/new?dashboard=d1");
    const preview = await screen.findByRole("button", { name: t("reports.preview") });
    await waitFor(() => expect(preview.getAttribute("aria-disabled")).toBeNull());
    await user.click(preview);
    await waitFor(() =>
      expect(document.querySelector("iframe")?.getAttribute("src")).toBe(ADDRESS),
    );
    expect(screen.queryByText(t("reports.previewPage.nothing"))).toBeNull();
    expect(server.areas.reports.previews.at(-1)).toMatchObject({ dashboardId: "d1" });
  });

  it("draws unsaved changes from the form and says so", async () => {
    const { user, server } = open("/reports/r1", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
    });
    await user.type(await screen.findByLabelText("Name"), " neu");
    await user.click(screen.getByRole("button", { name: t("reports.preview") }));
    expect(await screen.findByText(t("reports.previewPage.changed"))).toBeTruthy();
    await waitFor(() =>
      expect(server.areas.reports.previews.at(-1)).toMatchObject({
        name: "Wochenbericht Vertrieb neu",
      }),
    );
    // Back on the settings the change is still there.
    await user.click(screen.getByRole("link", { name: t("reports.tab.settings") }));
    expect(((await screen.findByLabelText("Name")) as HTMLInputElement).value).toBe(
      "Wochenbericht Vertrieb neu",
    );
  });
});

describe("the runs tab (board Redesign089, frame 7)", () => {
  it("counts problems, filters them and opens a run with what happened and what to do", async () => {
    const { user, location } = open("/reports/r1/runs", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.runs.r1 = [
        fakeRun("x2", {
          status: "failed",
          attempt: 2,
          sent: 0,
          error: { code: "reports.attachment_too_large", message: "" },
        }),
        fakeRun("x1"),
      ];
    });
    const problems = await screen.findByRole("radio", { name: /With problems/ });
    expect(problems.textContent).toContain("1");
    expect(screen.getByText(/Last 30 days:/)).toBeTruthy();
    await user.click(problems);
    await waitFor(() => expect(location().search).toMatchObject({ filter: "problems" }));
    const toggles = within(screen.getByRole("table")).getAllByRole("button", { expanded: false });
    expect(toggles).toHaveLength(1);
    await user.click(toggles[0] as HTMLElement);
    await waitFor(() => expect(location().search).toMatchObject({ run: "x2" }));
    expect(screen.getByRole("heading", { name: t("reports.runsPage.happened") })).toBeTruthy();
    expect(screen.getByText(t("reports.runsPage.secondAttempt"))).toBeTruthy();
    expect(screen.getByText(t("reports.runsPage.todo.attachment_too_large"))).toBeTruthy();
  });

  it("counts the whole last 30 days, loading the runs on to there, and no older ones", async () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    open("/reports/r1/runs", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.runsPageSize = 2;
      s.areas.reports.runs.r1 = [1, 5, 10, 20, 29, 40].map((ago) =>
        fakeRun(`y${ago}`, { scheduledFor: now - ago * day, createdAt: now - ago * day }),
      );
    });
    const line = t("reports.runsPage.last30", {
      summary: [
        t("reports.runsPage.sumSent", { count: 5 }),
        t("reports.runsPage.sumPartial", { count: 0 }),
        t("reports.runsPage.sumFailed", { count: 0 }),
        t("reports.runsPage.sumSkipped", { count: 0 }),
      ].join(" · "),
    });
    await waitFor(() => expect(screen.getByText(line)).toBeTruthy());
  });

  it("names a test run as such", async () => {
    open("/reports/r1/runs?run=t1", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.runs.r1 = [fakeRun("t1", { trigger: "test" as "manual" })];
    });
    expect(await screen.findByText(t("reports.runsPage.trigger.test"))).toBeTruthy();
    expect(screen.getByText(t("reports.runsPage.testOnly"))).toBeTruthy();
  });

  it("opens the run an address names", async () => {
    open("/reports/r1/runs?run=x1", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.runs.r1 = [fakeRun("x1")];
    });
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("button", { expanded: true })).toBeTruthy();
    expect(screen.getByText(t("reports.runsPage.allSent", { count: 3 }))).toBeTruthy();
  });

  it("counts a run that left someone out as a problem", () => {
    expect(hasRunProblem(fakeRun("a"))).toBe(false);
    expect(hasRunProblem(fakeRun("b", { skippedRecipients: 1 }))).toBe(true);
    expect(hasRunProblem(fakeRun("c", { status: "skipped" }))).toBe(true);
  });
});

describe("the preview and the runs on a phone (board Redesign089, frame 9)", () => {
  it("embeds no PDF: the file stands with Öffnen", async () => {
    stubPhone();
    open("/reports/r1/preview", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
    });
    expect(await screen.findByText("wochenbericht.pdf")).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("draws a run as lines and opens it from its button", async () => {
    stubPhone();
    const { user, location } = open("/reports/r1/runs", (s) => {
      s.areas.reports.reports = [fakeReport("r1")];
      s.areas.reports.runs.r1 = [
        fakeRun("x2", {
          status: "failed",
          attempt: 2,
          sent: 0,
          error: { code: "reports.attachment_too_large", message: "" },
        }),
      ];
    });
    const list = await screen.findByRole("list", { name: t("reports.tab.runs") });
    expect(screen.queryByRole("table")).toBeNull();
    const row = within(list).getAllByRole("listitem")[0] as HTMLElement;
    const lines = [...(row.querySelector(".report-runs__phone")?.children ?? [])].map(
      (line) => line.textContent ?? "",
    );
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain("0 of");
    await user.click(within(row).getByRole("button", { expanded: false }));
    await waitFor(() => expect(location().search).toMatchObject({ run: "x2" }));
    expect(screen.getByText(t("reports.runsPage.todo.attachment_too_large"))).toBeTruthy();
  });
});
