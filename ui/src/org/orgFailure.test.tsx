import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { openAdmin } from "../features/admin/test/openAdmin";
import { error } from "../test/fakeServer";

/**
 * SW-UI-1 (docs/quality/sweep-088/ui.md): while `GET /api/orgs/{orgId}` fails, a page of the
 * settings frame must not ask for it again without end. A new observer of a failed query
 * refetches on mount, so a frame that takes its page down while the organization is "loading"
 * and puts it back when the answer fails started the request about 60 times a second.
 */

/** Requests of the organization's own record the page may start in this time: its first, and a retry. */
const MOST = 3;
const WAIT_MS = 2000;

const ORG_PATH = "/api/orgs/o1";

async function openWithOrgFailing(path: string, status: number, code: string) {
  const opened = await openAdmin(path, {
    // The page after the one the person is sent to; the organization's record is what fails.
    setupServer: (server) => {
      const answer = fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === ORG_PATH && (init?.method ?? "GET") === "GET") {
          server.calls.push({ method: "GET", path: String(input), body: undefined });
          return error(status, code);
        }
        return answer(input, init);
      });
    },
  });
  return opened;
}

function orgRequests(server: { calls: { method: string; path: string }[] }): number {
  return server.calls.filter((call) => call.method === "GET" && call.path === ORG_PATH).length;
}

const PAGES = ["/settings/profile", "/settings/transfer", "/settings/my-shares"];
const FAILURES: [number, string][] = [
  [500, "internal"],
  [403, "forbidden"],
];

describe("an organization that does not answer", () => {
  for (const path of PAGES) {
    for (const [status, code] of FAILURES) {
      it(`${path} asks for it a few times, not without end (${status})`, async () => {
        const { server } = await openWithOrgFailing(path, status, code);
        // The shell is drawn whatever the organization answers.
        expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeTruthy();
        await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
        expect(orgRequests(server)).toBeLessThanOrEqual(MOST);
      }, 15_000);
    }
  }
});

/**
 * #618 review, L4: an organization admin (no server admin) whose organization does not answer
 * stays where they are and is told so, with a way to ask again; the failed answer is no reason
 * to send them to the read pages or to show "No access" for a moment.
 */
describe("an organization admin whose organization does not answer", () => {
  for (const path of ["/admin/org/members", "/admin/org/roles", "/members"]) {
    it(`${path} says so calmly and stays`, async () => {
      const { location } = await openWithOrgFailing(path, 500, "internal");
      expect(await screen.findByText("The organization is not answering right now")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
      expect(location().pathname).toBe(path);
      expect(screen.queryByText("No access")).toBeNull();
      // No trail into Verwaltung, which would say the same.
      expect(screen.queryByRole("link", { name: "Administration" })).toBeNull();
    }, 15_000);
  }
});
