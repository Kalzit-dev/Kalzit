import { expect, type Page, type Request, type Route } from "@playwright/test";

/**
 * The crawler's page states besides "loaded" (docs/quality/sweep-088/plan.md, 2.1 "Variants"),
 * made with route handlers on the page's own data requests: the server is never changed, so
 * states run side by side with every other test.
 *
 * - empty: every list in the page's answers is empty, as in a fresh organization;
 * - error: the page's data answers fail with 500 (`forbidden`: 403, `unreachable`: no answer);
 * - loading: the page's data answers are held until the state is measured, then let through.
 *
 * The shell's own requests (the session, the preferences, the brand, sign-in) always reach the
 * server, so the state is the page's, not a broken app.
 */

export const STATES = ["loaded", "empty", "error", "forbidden", "unreachable", "loading"] as const;
export type PageState = (typeof STATES)[number];

/** Requests of the shell, never changed by a state. */
const SHELL =
  /\/api\/(me(\/preferences)?|auth(\/.*)?|setup(\/.*)?|branding(\/.*)?|health|version|orgs\/[^/]+\/appearance)(\?|$)/;

/** Whether a request is page data a state changes: a GET under /api/ that is not the shell's. */
export function isPageData(method: string, url: string): boolean {
  if (method !== "GET") return false;
  const path = new URL(url).pathname;
  return /\/api\//.test(path) && !SHELL.test(path);
}

/** A JSON answer as it would be in an organization without records: every list emptied. */
export function emptied(json: unknown): unknown {
  if (Array.isArray(json)) return [];
  if (json === null || typeof json !== "object") return json;
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(json as Record<string, unknown>)) {
    if (Array.isArray(value)) {
      body[key] = [];
    } else if (key === "nextCursor" || key === "next") {
      body[key] = null;
    } else if (key === "total" && typeof value === "number") {
      body[key] = 0;
    } else {
      body[key] = value;
    }
  }
  return body;
}

/** The error body the server sends (api/client.ts reads `error.code` and `error.message`). */
export function errorAnswer(status: 403 | 500): {
  status: number;
  json: unknown;
  headers: Record<string, string>;
} {
  return {
    status,
    json: {
      error:
        status === 403
          ? { code: "forbidden", message: "Not allowed (sweep state)." }
          : { code: "internal", message: "The server failed (sweep state)." },
    },
    // A retry comes at once (api/retry.ts reads Retry-After), so the state shows without waiting.
    headers: { "retry-after": "0" },
  };
}

/** What a state left on a page: the data requests it changed, and the ones it holds. */
export interface StateHandle {
  readonly state: PageState;
  /** Data requests the state answered or held so far. */
  changed(): number;
  /** Data requests started and not yet answered. */
  inFlight(): number;
  /** Resolves once the state holds at least one request (loading only). */
  held(): Promise<void>;
  /** Lets held requests through and stops holding; the page loads as usual. */
  release(): Promise<void>;
}

/**
 * Puts a page into a state before it opens its address. "loaded" changes nothing. Console lines
 * the state causes (failed requests) are the caller's to expect: `stateConsole` names them.
 */
export async function applyState(page: Page, state: PageState): Promise<StateHandle> {
  let changed = 0;
  let inFlight = 0;
  let holding = state === "loading";
  const heldRoutes: Route[] = [];
  let markHeld: () => void = () => {};
  const firstHeld = new Promise<void>((resolve) => {
    markHeld = resolve;
  });
  const handle: StateHandle = {
    state,
    changed: () => changed,
    inFlight: () => inFlight,
    held: () => firstHeld,
    release: async () => {
      holding = false;
      for (const route of heldRoutes.splice(0)) {
        await route.fallback();
      }
    },
  };
  if (state === "loaded") return handle;
  const started = (request: Request) => {
    if (isPageData(request.method(), request.url())) inFlight += 1;
  };
  const ended = (request: Request) => {
    if (isPageData(request.method(), request.url())) inFlight = Math.max(0, inFlight - 1);
  };
  page.on("request", started);
  page.on("requestfinished", ended);
  page.on("requestfailed", ended);
  await page.route(
    (url) => /\/api\//.test(url.pathname),
    async (route) => {
      const request = route.request();
      if (!isPageData(request.method(), request.url())) return route.fallback();
      changed += 1;
      switch (state) {
        case "loading":
          if (!holding) return route.fallback();
          heldRoutes.push(route);
          markHeld();
          return;
        case "error":
          return route.fulfill(errorAnswer(500));
        case "forbidden":
          return route.fulfill(errorAnswer(403));
        case "unreachable":
          return route.abort("connectionrefused");
        case "empty": {
          const response = await route.fetch();
          const type = response.headers()["content-type"] ?? "";
          if (!response.ok() || !type.includes("json")) return route.fulfill({ response });
          const headers = { ...response.headers() };
          delete headers["content-encoding"];
          delete headers["content-length"];
          return route.fulfill({ response, headers, json: emptied(await response.json()) });
        }
      }
    },
  );
  return handle;
}

/** The longest a state may take to show: the app loads and asks for its data. */
export const STATE_MS = 15_000;

/**
 * Waits until the page shows its state: the state changed at least one data request, and (but
 * for loading, which holds them) every data request is answered; then two frames are drawn. Only
 * for pages behind the sign-in: the pages before it ask the server for nothing a state changes.
 * A bounded wait on a condition, never a fixed time.
 */
export async function reachState(page: Page, handle: StateHandle): Promise<void> {
  if (handle.state === "loaded") {
    throw new Error("the loaded state is reached through the page's own ready check");
  }
  const options = { timeout: STATE_MS, message: `the ${handle.state} state did not show` };
  await expect.poll(() => handle.changed() > 0, options).toBe(true);
  if (handle.state !== "loading") {
    await expect.poll(() => handle.inFlight() === 0, options).toBe(true);
  }
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

/** The console lines a state makes the browser log, for the console guard to expect. */
export function stateConsole(state: PageState): RegExp[] {
  switch (state) {
    case "error":
      return [/status of 500/];
    case "forbidden":
      return [/status of 403/];
    case "unreachable":
      return [/net::ERR_CONNECTION_REFUSED|Failed to fetch|NetworkError/];
    default:
      return [];
  }
}
