import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CURRENT as CURRENT_VERSION } from "virtual:kalzit-release-notes";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  buildNotices,
  fromCargoMetadata,
  fromPackageLock,
  isStrict,
  merge,
  SEE_FILE,
} from "../../../scripts/licenses.mjs";
import { setLanguage } from "../../i18n/i18n";
import { resetBasePath, withBase } from "../../lib/basePath";
import type { UpdateStatus } from "../admin/server/updatesApi";
import { openAdmin } from "../admin/test/openAdmin";
import {
  filterLicenses,
  LICENSE_TEXT_URL,
  LICENSES_PER_PAGE,
  NOTICES_URL,
  websiteUrl,
} from "./AboutSection";
import {
  crossing,
  EDGES,
  FACES,
  hull,
  phaseAt,
  project,
  SHAPE,
  STILL_PHASE,
  type Vec3,
} from "./crystal";
import { serveReleaseNotes } from "./releaseNotes/test/serveNotes";
import { buildIndex, search } from "./search";
import { SECTIONS } from "./sections";
import { updateStatus } from "./test/updateStatus";

function section() {
  return screen.findByRole("heading", { level: 1, name: "About Kalzit" });
}

const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0";

/** The update routes answer `status`; the calls they got are listed. */
function serveUpdates(status: UpdateStatus | Response): string[] {
  const calls: string[] = [];
  const inner = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path.startsWith("/api/admin/updates")) {
      calls.push(`${init?.method ?? "GET"} ${path}`);
      return status instanceof Response
        ? status.clone()
        : new Response(JSON.stringify(status), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
    }
    return inner(input, init);
  });
  return calls;
}

/** A list of `count` packages, served as the build writes it. */
function serveLicenses(count: number): void {
  const inner = globalThis.fetch;
  const list = Array.from({ length: count }, (_, i) => ({
    name: `pkg-${String(i + 1).padStart(2, "0")}`,
    version: "1.0.0",
    license: i === 0 ? "Apache-2.0" : "MIT",
    source: i % 2 === 0 ? "rust" : "npm",
  }));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("/third-party-licenses.json")) {
      return new Response(JSON.stringify(list), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return inner(input, init);
  });
}

function asFirefox() {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(FIREFOX);
}

function noCanvas() {
  // jsdom has no canvas; the picture is decoration and must not be needed.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
}

/** 2027-01-15, when the update source was last asked. */
const CHECKED = 1_800_000_000_000;

const VIEWER = { isServerAdmin: false, permissions: [] };

describe("settings, About (board About088)", () => {
  it("is open to every member; without server rights it stands alone, named only by itself", async () => {
    noCanvas();
    await openAdmin("/admin/server/about", VIEWER);
    await section();
    // No section list, and the path is the page alone (D1).
    expect(screen.queryByRole("navigation", { name: "Administration sections" })).toBeNull();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumbs" });
    expect(
      within(crumbs)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["About Kalzit"]);
    cleanup();
    // An organization admin opens it the same way: no list of the organization's sections.
    await openAdmin("/admin/server/about", { isServerAdmin: false });
    await section();
    expect(screen.queryByRole("navigation", { name: "Administration sections" })).toBeNull();
    cleanup();
    await openAdmin("/admin/server/about", {
      isServerAdmin: true,
      setupServer: () => serveUpdates(updateStatus()),
    });
    await section();
    const nav = await screen.findByRole("navigation", { name: "Administration sections" });
    const links = within(nav).getAllByRole("link");
    expect(links.at(-1)?.textContent).toBe("About Kalzit");
    expect(links.at(-1)?.getAttribute("aria-current")).toBe("page");
  });

  it("shows a server admin the build, the update state and this installation", async () => {
    noCanvas();
    asFirefox();
    let calls: string[] = [];
    await openAdmin("/admin/server/about", {
      isServerAdmin: true,
      setupServer: () => {
        calls = serveUpdates(
          updateStatus({ lastCheck: { at: CHECKED, latest: null, error: null } }),
        );
      },
    });
    await section();
    expect(
      await screen.findByText("Version 0.1.0 · build a1b2c3d4e · built on 2026-10-25"),
    ).toBeTruthy();
    expect(screen.getByText("The sunstone that makes hidden structure visible.")).toBeTruthy();

    // The update state in one line with the way to the Updates page; it starts no check (D3).
    const update = await screen.findByRole("list", { name: "Update state" });
    expect(await within(update).findByText("Kalzit is up to date")).toBeTruthy();
    expect(within(update).getByText("Up to date")).toBeTruthy();
    expect(within(update).getByRole("link", { name: "Go to updates" }).getAttribute("href")).toBe(
      "/admin/server/updates",
    );
    expect(calls).toEqual(["GET /api/admin/updates"]);

    const install = screen.getByRole("region", { name: "This installation" });
    const value = (title: string) =>
      within(install)
        .getByRole("heading", { name: title })
        .closest("li")
        ?.querySelector(".about-value")?.textContent;
    expect(value("Server")).toBe("Linux x64");
    expect(value("Database")).toBe("SQLite");
    expect(value("Data folder")).toBe("Default location");
    expect(value("Browser")).toBe("Firefox 145 on Windows");
    expect(value("Interface")).toMatch(/^English · theme /);
    // A configuration warning the server reports; codes this UI does not know are left out.
    expect(within(install).getAllByRole("note")).toHaveLength(1);
    expect(within(install).getByRole("note").textContent).toContain("database password");
    expect(within(install).queryByText(/Only server admins see/)).toBeNull();
  });

  it("shows a person without server rights the version and date only, and asks nothing of updates", async () => {
    noCanvas();
    let calls: string[] = [];
    await openAdmin("/admin/server/about", {
      ...VIEWER,
      setupServer: () => {
        calls = serveUpdates(updateStatus());
      },
    });
    await section();
    expect(await screen.findByText("Version 0.1.0 · built on 2026-10-25")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Update state" })).toBeNull();
    const install = screen.getByRole("region", { name: "This installation" });
    for (const hidden of ["Server", "Database", "Data folder"]) {
      expect(within(install).queryByRole("heading", { name: hidden }), hidden).toBeNull();
    }
    expect(within(install).getByRole("heading", { name: "Browser" })).toBeTruthy();
    expect(
      within(install).getByText("Only server admins see build, server and database."),
    ).toBeTruthy();
    expect(screen.queryByText(/a1b2c3d4e/)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("copies exactly what each person sees for a bug report, and says so", async () => {
    noCanvas();
    asFirefox();
    const admin = await openAdmin("/admin/server/about", {
      isServerAdmin: true,
      setupServer: () =>
        serveUpdates(updateStatus({ lastCheck: { at: CHECKED, latest: null, error: null } })),
    });
    await screen.findByText("Kalzit is up to date");
    await admin.user.click(screen.getByRole("button", { name: "Copy for a bug report" }));
    const theme = (await navigator.clipboard.readText()).match(/theme (\S+),/)?.[1] ?? "";
    expect(await navigator.clipboard.readText()).toBe(
      [
        "Kalzit 0.1.0 (build a1b2c3d4e, 2026-10-25)",
        "Server: Linux x64, SQLite",
        "Data folder: default location",
        "Updates: up to date, last checked 2027-01-15",
        "Browser: Firefox 145 on Windows",
        FIREFOX,
        `Interface: en, theme ${theme}, window ${window.innerWidth} x ${window.innerHeight}`,
        "Page: /admin/server/about",
      ].join("\n"),
    );
    expect(["light", "dark", "paper", "calcite", "graphite", "night", "contrast"]).toContain(theme);
    expect(await screen.findByText("Details copied.")).toBeTruthy();
    // The preview shows the same text before anything is copied.
    expect(document.querySelector(".about-preview__text")?.textContent).toBe(
      await navigator.clipboard.readText(),
    );
    cleanup();

    const viewer = await openAdmin("/admin/server/about", VIEWER);
    await screen.findByText("Version 0.1.0 · built on 2026-10-25");
    await viewer.user.click(screen.getByRole("button", { name: "Copy for a bug report" }));
    expect(await navigator.clipboard.readText()).toBe(
      [
        "Kalzit 0.1.0 (2026-10-25)",
        "Browser: Firefox 145 on Windows",
        FIREFOX,
        `Interface: en, theme ${theme}, window ${window.innerWidth} x ${window.innerHeight}`,
        "Page: /admin/server/about",
      ].join("\n"),
    );
  });

  it("opens and selects the text when the browser refuses the clipboard", async () => {
    noCanvas();
    const { user } = await openAdmin("/admin/server/about", VIEWER);
    await screen.findByText("Version 0.1.0 · built on 2026-10-25");
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("NotAllowedError"));
    const button = screen.getByRole("button", { name: "Copy for a bug report" });
    await user.click(button);
    expect(
      await screen.findByText(
        "Your browser did not allow copying. The text below is selected; copy it from there.",
      ),
    ).toBeTruthy();
    const details = document.querySelector<HTMLDetailsElement>(".about-preview details");
    expect(details?.open).toBe(true);
    expect(window.getSelection()?.toString()).toContain("Kalzit 0.1.0 (2026-10-25)");
    expect(screen.queryByText("Details copied.")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("keeps the places of a server admin's details while they load", async () => {
    noCanvas();
    let release = () => {};
    await openAdmin("/admin/server/about", {
      isServerAdmin: true,
      setupServer: (server) => {
        release = server.holdNext("/api/about");
        serveUpdates(updateStatus());
      },
    });
    const install = await screen.findByRole("region", { name: "This installation" });
    const titles = ["Server", "Database", "Data folder"];
    for (const title of titles) {
      const line = within(install).getByRole("heading", { name: title }).closest("li");
      expect(line?.querySelector("[aria-busy]"), title).not.toBeNull();
    }
    release();
    await waitFor(() => expect(install.querySelector("[aria-busy]")).toBeNull());
    for (const title of titles) {
      expect(within(install).getByRole("heading", { name: title }), title).toBeTruthy();
    }
  });

  it("stays readable when the details of this installation do not load", async () => {
    noCanvas();
    const { user, server } = await openAdmin("/account/profile", VIEWER);
    server.failNext("/api/about", 500, "internal");
    await user.click(await screen.findByRole("button", { name: "Help" }));
    await user.click(await screen.findByRole("menuitem", { name: "About Kalzit" }));
    expect(
      await screen.findByText(
        "The details of this installation could not be loaded. The release notes, help and license below are not affected.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: "Help and links" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "License" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Copy for a bug report" }));
    expect((await navigator.clipboard.readText()).split("\n")[0]).toBe("Kalzit: version unknown");
  });

  it("shows the update state that could not load, with a way to try again", async () => {
    noCanvas();
    await openAdmin("/admin/server/about", {
      isServerAdmin: true,
      setupServer: () =>
        serveUpdates(
          new Response(JSON.stringify({ error: { code: "internal" } }), { status: 500 }),
        ),
    });
    const update = await screen.findByRole("list", { name: "Update state" });
    expect(await within(update).findByText("The update state could not be loaded.")).toBeTruthy();
    expect(within(update).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("names a new version, and the one warning state, in words", async () => {
    noCanvas();
    const available = updateStatus({
      available: {
        version: "0.2.0",
        channel: "stable",
        size: 1,
        sha256: "",
        notes: "",
        notesUrl: null,
        highlights: [],
        releasedAt: null,
        minimumVersion: null,
        keyId: "k",
        staged: true,
      },
    });
    await openAdmin("/admin/server/about", {
      isServerAdmin: true,
      setupServer: () => serveUpdates(available),
    });
    const update = await screen.findByRole("list", { name: "Update state" });
    expect(await within(update).findByText("Kalzit 0.2.0 is available")).toBeTruthy();
    expect(within(update).getByText("New version")).toBeTruthy();
    expect(within(update).getByText("Downloaded and verified.")).toBeTruthy();
    cleanup();
    const failing = updateStatus({
      lastCheck: {
        at: CHECKED,
        latest: null,
        error: { reason: "updates.signature_invalid", params: {}, message: "bad signature" },
      },
    });
    await openAdmin("/admin/server/about", {
      isServerAdmin: true,
      setupServer: () => serveUpdates(failing),
    });
    const failed = await screen.findByRole("list", { name: "Update state" });
    expect(await within(failed).findByText("The last check failed")).toBeTruthy();
    expect(within(failed).getByText("Failed")).toBeTruthy();
    expect(failed.querySelector('[data-tone="warning"]')).not.toBeNull();
  });

  it("links the handbook inside Kalzit, and the places outside it in a new tab", async () => {
    noCanvas();
    await openAdmin("/admin/server/about", VIEWER);
    await section();
    const links = screen.getByRole("region", { name: "Help and links" });
    const href = (name: string) =>
      within(links)
        .getByRole("link", { name: new RegExp(`^${name}`) })
        .getAttribute("href") ?? "";
    expect(href("Handbook")).toMatch(/^\/handbook\//);
    expect(href("Website")).toBe("https://kalzit.dev/");
    expect(href("Source code")).toBe("https://github.com/Kalzit-dev/Kalzit");
    expect(href("Open an issue")).toBe("https://github.com/Kalzit-dev/Kalzit/issues");
    expect(href("Disclose a vulnerability")).toBe(
      "https://github.com/Kalzit-dev/Kalzit/blob/main/SECURITY.md",
    );
    const outside = within(links).getByRole("link", { name: /^Source code/ });
    expect(outside.getAttribute("target")).toBe("_blank");
    expect(outside.textContent).toContain("opens in a new tab");
    const handbook = within(links).getByRole("link", { name: /^Handbook/ });
    expect(handbook.getAttribute("target")).toBeNull();
    // Kalzit sends nothing: reporting a problem is a plain link without the details (D6).
    expect(href("Open an issue")).not.toContain("?");
  });

  it("shows this version's lead open and its sections folded with their count, offline", async () => {
    noCanvas();
    const { user } = await openAdmin("/admin/server/about", {
      ...VIEWER,
      setupServer: serveReleaseNotes,
    });
    await section();
    const card = await screen.findByRole("region", { name: "Release notes" });
    const current = await within(card).findByRole("region", {
      name: `Kalzit ${CURRENT_VERSION} this version`,
    });
    // The lead is open and English; "Improved" and "Fixed" are folded under their count (D4).
    await waitFor(() => expect(current.querySelector('[lang="en"]')).not.toBeNull());
    const summaries = [...current.querySelectorAll("summary")].map((s) => s.textContent ?? "");
    expect(summaries.length).toBeGreaterThan(0);
    for (const summary of summaries) {
      expect(summary).toMatch(/^(Improved|Fixed) \d+ items?$/);
    }
    for (const details of current.querySelectorAll("details")) {
      expect(details.open).toBe(false);
    }
    expect(within(card).queryByText(/Checklist for Windows/)).toBeNull();
    // No link of the notes leads outside Kalzit.
    for (const link of within(card).queryAllByRole("link")) {
      expect(link.getAttribute("href") ?? "", link.textContent ?? "").toMatch(/^\/handbook\//);
    }
    expect(
      within(card).getByText("The release notes are part of Kalzit and need no internet."),
    ).toBeTruthy();

    // Five earlier versions, the rest behind "Show older versions".
    const earlier = within(card).getByRole("region", { name: "Earlier versions" });
    expect(within(earlier).getAllByRole("listitem")).toHaveLength(5);
    expect(within(earlier).queryByText("Kalzit 0.8.0")).toBeNull();
    await user.click(within(earlier).getByRole("button", { name: "Show older versions" }));
    expect(within(earlier).getAllByRole("listitem").length).toBeGreaterThan(5);
    const older = within(earlier).getByText("Kalzit 0.8.1");
    const details = older.closest("details");
    expect(details?.open).toBe(false);
    await user.click(older);
    expect(details?.open).toBe(true);
    await waitFor(() =>
      expect(
        [...(details as HTMLElement).querySelectorAll("details summary")].map((x) => x.textContent),
      ).toContainEqual(expect.stringMatching(/^Improved \d+ items?$/)),
    );
  });

  it("says when an earlier version's notes do not load, with a way to try again", async () => {
    noCanvas();
    const { user } = await openAdmin("/admin/server/about", {
      ...VIEWER,
      setupServer: serveReleaseNotes,
    });
    await section();
    const card = await screen.findByRole("region", { name: "Release notes" });
    const earlier = await within(card).findByRole("region", { name: "Earlier versions" });
    const first = within(earlier).getAllByRole("listitem")[0] as HTMLElement;
    const version = first.querySelector("summary")?.textContent?.replace("Kalzit ", "") ?? "";
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes(`kalzit-release-notes-${version}.json`)
        ? new Response("", { status: 404 })
        : inner(input, init),
    );
    await user.click(within(first).getByText(`Kalzit ${version}`));
    expect(
      await within(first).findByText(`The release notes of ${version} could not be loaded.`),
    ).toBeTruthy();
    expect(within(first).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("speaks German with du and the glossary's words", async () => {
    noCanvas();
    await openAdmin("/admin/server/about", { ...VIEWER, setupServer: serveReleaseNotes });
    await section();
    await screen.findByRole("region", { name: "Release notes" });
    act(() => setLanguage("de"));
    expect(await screen.findByRole("heading", { level: 1, name: "Über Kalzit" })).toBeTruthy();
    expect(
      screen.getByText("Welche Version läuft, was sie gebracht hat und unter welcher Lizenz."),
    ).toBeTruthy();
    const card = await screen.findByRole("region", { name: "Versionshinweise" });
    expect(
      await within(card).findByText(
        "Die Versionshinweise gibt es nur auf Englisch; sie sind Teil von Kalzit und brauchen kein Internet.",
      ),
    ).toBeTruthy();
    expect(within(card).getByRole("heading", { name: "Frühere Versionen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Für Fehlerbericht kopieren" })).toBeTruthy();
    const links = screen.getByRole("region", { name: "Hilfe und Links" });
    expect(within(links).getByRole("link", { name: /^Website/ })).toBeTruthy();
    expect(within(links).getByRole("link", { name: /^Handbuch/ })).toBeTruthy();
    expect(screen.queryByText(/Release Notes|Webseite/)).toBeNull();
  });

  it("folds what the license asks and the packages, and links the shipped texts", async () => {
    noCanvas();
    const { user } = await openAdmin("/admin/server/about", VIEWER);
    await section();
    const license = screen.getByRole("region", { name: "License" });
    expect(
      within(license).getByText("GNU Affero General Public License v3.0 (AGPL-3.0)"),
    ).toBeTruthy();
    expect(
      within(license).getByText(
        /Independently developed, without code from other dashboard products\./,
      ),
    ).toBeTruthy();
    const full = within(license).getByRole("link", { name: /^Full license text\b/ });
    expect(full.getAttribute("href")).toBe("/LICENSE.txt");
    const asks = within(license).getByText("What the license asks of you").closest("details");
    expect(asks?.open).toBe(false);
    const packages = await within(license).findByText("3 packages");
    const third = packages.closest("details") as HTMLDetailsElement;
    expect(third.open).toBe(false);
    await user.click(within(third).getByText("Third-party licenses"));
    expect(third.open).toBe(true);
    const notices = within(third).getByRole("link", {
      name: /^Full license texts of these packages/,
    });
    expect(notices.getAttribute("href")).toBe("/THIRD-PARTY-NOTICES.txt");
    const table = within(third).getByRole("table", { name: "Third-party packages" });
    expect(within(table).getByRole("cell", { name: "axum" })).toBeTruthy();
    expect(within(third).getByText("3 of 3 packages")).toBeTruthy();
    await user.type(within(third).getByRole("searchbox", { name: "Search packages" }), "apache");
    expect(within(table).getByRole("cell", { name: "sqlx" })).toBeTruthy();
    expect(within(table).queryByRole("cell", { name: "axum" })).toBeNull();
    expect(within(third).getByText("1 of 3 packages")).toBeTruthy();
    await user.clear(within(third).getByRole("searchbox", { name: "Search packages" }));
    await user.type(within(third).getByRole("searchbox", { name: "Search packages" }), "gpl");
    expect(within(third).getByText("No package matches “gpl”.")).toBeTruthy();
  });

  it("pages through the packages 25 at a time, the search over all pages", async () => {
    noCanvas();
    const { user } = await openAdmin("/admin/server/about", {
      ...VIEWER,
      setupServer: () => serveLicenses(60),
    });
    await section();
    const third = (await screen.findByText("60 packages")).closest("details") as HTMLElement;
    await user.click(within(third).getByText("Third-party licenses"));
    const table = within(third).getByRole("table", { name: "Third-party packages" });
    expect(within(table).getAllByRole("row")).toHaveLength(LICENSES_PER_PAGE + 1);
    expect(within(third).getByText("Page 1 of 3")).toBeTruthy();
    await user.click(within(third).getByRole("button", { name: "Next page" }));
    expect(within(third).getByText("Page 2 of 3")).toBeTruthy();
    expect(within(table).getByRole("cell", { name: "pkg-26" })).toBeTruthy();
    // A search goes over every page and starts at its first.
    await user.type(within(third).getByRole("searchbox", { name: "Search packages" }), "pkg-01");
    expect(within(table).getByRole("cell", { name: "pkg-01" })).toBeTruthy();
    expect(within(third).queryByRole("navigation", { name: "Third-party packages" })).toBeNull();
  });

  it("says so when the build wrote no license list", async () => {
    noCanvas();
    const { user, server } = await openAdmin("/account/profile", VIEWER);
    server.failNext("/third-party-licenses.json", 404, "not_found");
    await user.click(await screen.findByRole("button", { name: "Help" }));
    await user.click(await screen.findByRole("menuitem", { name: "About Kalzit" }));
    const third = (await screen.findByText("Third-party licenses")).closest(
      "details",
    ) as HTMLElement;
    await user.click(within(third).getByText("Third-party licenses"));
    expect(
      await within(third).findByText(
        /The list of third-party licenses is created when Kalzit is built/,
      ),
    ).toBeTruthy();
    expect(within(third).queryByRole("searchbox", { name: "Search packages" })).toBeNull();
  });

  it("puts the server's base path before the shipped texts", () => {
    const meta = document.createElement("meta");
    meta.name = "kalzit-base-path";
    meta.content = "/kalzit";
    document.head.append(meta);
    resetBasePath();
    try {
      expect(withBase(LICENSE_TEXT_URL)).toBe("/kalzit/LICENSE.txt");
      expect(withBase(NOTICES_URL)).toBe("/kalzit/THIRD-PARTY-NOTICES.txt");
    } finally {
      meta.remove();
      resetBasePath();
    }
  });

  it("ends with the name and who develops Kalzit", async () => {
    noCanvas();
    await openAdmin("/admin/server/about", VIEWER);
    await section();
    const foot = document.querySelector(".about-foot");
    expect(foot?.textContent).toContain("The name.");
    expect(foot?.textContent).toContain("Calcite is a crystal that splits a ray of light in two.");
    expect(foot?.textContent).toContain("Kalzit is developed by MouseWerk.");
  });

  it("draws the small crystal as decoration, hidden from assistive technology", async () => {
    noCanvas();
    await openAdmin("/admin/server/about", VIEWER);
    await section();
    const canvas = document.querySelector("canvas");
    expect(canvas?.closest(".about-id__crystal")).not.toBeNull();
    expect(canvas?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("is found by the settings search", async () => {
    const access = {
      permissions: { isServerAdmin: false, has: () => false } as never,
      orgId: undefined,
    };
    const results = search(buildIndex(SECTIONS, access), "lizenz");
    expect(results.some((entry) => entry.sectionId === "about")).toBe(true);
    expect(search(buildIndex(SECTIONS, access), "agpl")[0]?.sectionId).toBe("about");
  });
});

describe("third-party license list", () => {
  const metadata = {
    workspace_members: ["kalzit 0.1.0", "kalzit-release 0.1.0"],
    packages: [
      { id: "kalzit 0.1.0", name: "kalzit", version: "0.1.0", license: "AGPL-3.0-only" },
      { id: "kalzit-release 0.1.0", name: "kalzit-release", version: "0.1.0", license: null },
      { id: "axum 0.8.9", name: "axum", version: "0.8.9", license: "MIT" },
      { id: "tower 0.5.2", name: "tower", version: "0.5.2", license: "MIT" },
      { id: "tempfile 3.0.0", name: "tempfile", version: "3.0.0", license: "MIT OR Apache-2.0" },
      { id: "cc 1.0.0", name: "cc", version: "1.0.0", license: "MIT OR Apache-2.0" },
    ],
    resolve: {
      nodes: [
        {
          id: "kalzit 0.1.0",
          deps: [
            { pkg: "axum 0.8.9", dep_kinds: [{ kind: null }] },
            { pkg: "tempfile 3.0.0", dep_kinds: [{ kind: "dev" }] },
            { pkg: "cc 1.0.0", dep_kinds: [{ kind: "build" }] },
          ],
        },
        { id: "axum 0.8.9", deps: [{ pkg: "tower 0.5.2", dep_kinds: [{ kind: null }] }] },
        { id: "tower 0.5.2", deps: [] },
        { id: "tempfile 3.0.0", deps: [] },
        { id: "cc 1.0.0", deps: [] },
      ],
    },
  };

  it("takes the crates the binary links, not the workspace, tests or build tools", () => {
    const crates = fromCargoMetadata(metadata);
    expect(crates.map((crate) => crate.name).sort()).toEqual(["axum", "tower"]);
    expect(crates.find((crate) => crate.name === "axum")).toEqual({
      name: "axum",
      version: "0.8.9",
      license: "MIT",
      source: "rust",
    });
  });

  it("takes the npm packages of the lock file that are not dev-only", () => {
    const lock = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../../../package-lock.json"), "utf8"),
    );
    const packages = fromPackageLock(lock);
    expect(packages.length).toBeGreaterThan(10);
    const react = packages.find((entry) => entry.name === "react");
    expect(react?.license).toBe("MIT");
    expect(react?.source).toBe("npm");
    expect(packages.some((entry) => entry.name === "vitest")).toBe(false);
    expect(packages.every((entry) => entry.version !== "unknown" && entry.license !== "")).toBe(
      true,
    );
  });

  it("keeps the path of a package out of its entry and names a crate with a license file", () => {
    const crates = fromCargoMetadata({
      ...metadata,
      packages: metadata.packages.map((pkg) =>
        pkg.name === "axum"
          ? { ...pkg, license: null, manifest_path: "/registry/axum-0.8.9/Cargo.toml" }
          : pkg,
      ),
    });
    const axum = crates.find((crate) => crate.name === "axum");
    expect(axum?.license).toBe(SEE_FILE);
    expect(Object.keys(axum ?? {})).toEqual(["name", "version", "license", "source"]);
    expect(JSON.stringify(crates)).not.toContain("registry");
  });

  it("collects each distinct license text once with the packages that ship it", () => {
    const root = mkdtempSync(join(tmpdir(), "kalzit-notices-"));
    const entry = (name: string, text?: string) => {
      const dir = join(root, "node_modules", name);
      mkdirSync(dir, { recursive: true });
      if (text !== undefined) {
        writeFileSync(join(dir, "LICENSE-MIT"), text);
      }
      return fromPackageLock(
        { packages: { [`node_modules/${name}`]: { version: "1.0.0", license: "MIT" } } },
        root,
      )[0];
    };
    const license = (holder: string) => ["MIT License", "", `Copyright (c) ${holder}`].join("\n");
    const notices = buildNotices([
      entry("alpha", license("A")),
      entry("beta", license("A")),
      entry("gamma", license("C")),
      entry("delta"),
    ] as never);
    expect(notices.match(/Copyright \(c\) A/g)).toHaveLength(1);
    expect(notices).toContain(["alpha 1.0.0 (npm, MIT)", "beta 1.0.0 (npm, MIT)"].join("\n"));
    expect(notices).toContain("Copyright (c) C");
    expect(notices).toContain("Packages that ship no license file");
    expect(notices).toContain("delta 1.0.0");
  });

  it("fails hard only where a release could be affected", () => {
    expect(isStrict({})).toBe(false);
    expect(isStrict({ CI: "true" })).toBe(true);
    expect(isStrict({ CI: "true", KALZIT_LICENSES_STRICT: "0" })).toBe(false);
    expect(isStrict({ KALZIT_LICENSES_STRICT: "1" })).toBe(true);
  });

  it("merges both lists sorted by name without duplicates", () => {
    const merged = merge(fromCargoMetadata(metadata), [
      { name: "react", version: "19.3.1", license: "MIT", source: "npm" },
      { name: "axum", version: "0.8.9", license: "MIT", source: "rust" },
    ]);
    expect(merged.map((entry) => entry.name)).toEqual(["axum", "react", "tower"]);
  });

  it("filters by every word, in name, version or license", () => {
    const entries = merge(fromCargoMetadata(metadata));
    expect(filterLicenses(entries, "").length).toBe(2);
    expect(filterLicenses(entries, "AXUM mit").map((entry) => entry.name)).toEqual(["axum"]);
    expect(filterLicenses(entries, "gpl")).toEqual([]);
  });
});

describe("calcite crystal", () => {
  const shape = project(0, 100, { x: 0, y: 0 });

  it("has the cleavage angle of calcite between the edges that meet at the long diagonal", () => {
    expect(FACES).toHaveLength(6);
    expect(EDGES).toHaveLength(12);
    const [origin, a, b] = [SHAPE[0], SHAPE[1], SHAPE[2]] as [Vec3, Vec3, Vec3];
    const edge = (to: Vec3): Vec3 => [to[0] - origin[0], to[1] - origin[1], to[2] - origin[2]];
    const [u, v] = [edge(a), edge(b)];
    const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const angle = (Math.acos(dot / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI;
    expect(angle).toBeCloseTo(78.08, 1);
  });

  it("stands upright: its long diagonal is vertical", () => {
    const top = shape.points[7];
    const bottom = shape.points[0];
    expect(Math.abs((top?.x ?? 1) - (bottom?.x ?? 0))).toBeLessThan(1e-9);
    expect(Math.abs((top?.y ?? 0) - (bottom?.y ?? 0))).toBeGreaterThan(50);
  });

  it("finds where a horizontal beam enters and leaves", () => {
    const outline = hull(project(0.6, 100, { x: 200, y: 100 }).points);
    const span = crossing(outline, 100);
    expect(span).not.toBeNull();
    expect((span?.xIn ?? 0) < 200 && (span?.xOut ?? 0) > 200).toBe(true);
    expect(crossing(outline, 1000)).toBeNull();
  });

  it("splits the light and shows the structure at the still picture, and neither at the start", () => {
    const start = phaseAt(0);
    expect([start.travel, start.split, start.reveal]).toEqual([0, 0, 0]);
    const still = phaseAt(STILL_PHASE);
    expect(still.split).toBeGreaterThan(0.9);
    expect(still.reveal).toBeGreaterThan(0.9);
    const end = phaseAt(1);
    expect(end.light).toBe(0);
  });
});

describe("websiteUrl", () => {
  it("points German readers at the German pages and everyone else at the English ones", () => {
    expect(websiteUrl("en")).toBe("https://kalzit.dev/");
    expect(websiteUrl("de")).toBe("https://kalzit.dev/de/");
    expect(websiteUrl("de", "docs/")).toBe("https://kalzit.dev/de/docs/");
  });
});
