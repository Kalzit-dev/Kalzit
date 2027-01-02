import { join } from "node:path";
import type { APIResponse, Locator, Page } from "@playwright/test";
import { Api, fixturesDir, unique } from "./api";
import { t } from "./i18n";
import { type ConsoleGuard, expect, signIn } from "./test";

/** Seeds and shorthands of the alerting specs about what is kept while things move on. */

export const QUERY = "SELECT 'Nord' AS region, 5 AS amount UNION ALL SELECT 'West', 7";
/** No text column: the only label of the instance is the one the server adds. */
export const PLAIN_QUERY = "SELECT 5 AS amount";

/** These specs provoke refused and lost requests; the browser logs each one. */
export function quiet(guard: ConsoleGuard): void {
  guard.allow(/Failed to load resource|ERR_|status of/);
}

/**
 * An organization of its own with its owner. Rules of these specs fire, and in the shared one the
 * count beside "Alerting" and the list of rules are what other files look at meanwhile.
 */
export async function ownOrg(): Promise<{ api: Api; enter: (page: Page) => Promise<void> }> {
  const admin = await Api.owner();
  const email = `${unique("alma.alert").replace(/[^a-z0-9.]+/g, ".")}@kalzit.test`;
  const password = `pw-${Math.random().toString(36).slice(2)}-e2e`;
  const person = await body<{ id: string }>(
    await admin.context.post("/api/admin/users", {
      data: { name: "Alma Alert", email, password },
    }),
    "create user",
  );
  await body(
    await admin.context.post("/api/admin/orgs", {
      data: { name: unique("Alarmwerk"), ownerUserId: person.id },
    }),
    "create organization",
  );
  await admin.dispose();
  return {
    api: await Api.signIn(email, password),
    enter: (page) => signIn(page, email, password),
  };
}

export async function body<T>(answer: APIResponse, what: string): Promise<T> {
  expect(answer.ok(), `${what}: ${answer.status()} ${await answer.text()}`).toBe(true);
  return (await answer.json()) as T;
}

export const alerting = (api: Api, path: string) => `/api/orgs/${api.orgId}/alerting${path}`;

export async function optIn(api: Api, id: string): Promise<void> {
  await body(
    await api.context.put(`/api/orgs/${api.orgId}/datasources/${id}/alerting`, {
      data: { enabled: true },
    }),
    "opt in",
  );
}

export async function source(api: Api, name = unique("Alert source")): Promise<string> {
  const id = await api.createSqliteSource(name, join(fixturesDir(), "sales.db"));
  await optIn(api, id);
  return id;
}

export interface StoredRule {
  id: string;
  name: string;
  description: string;
  version: number;
  state: string | null;
  paused: boolean;
  condition: { op: string; value?: number };
  reduce: { shape: string; function: string };
  intervalSecs: number;
  forSecs: number;
  rangeSecs: number;
  labels: Record<string, string>;
  datasourceId: string;
  instances?: { fingerprint: string; labels: Record<string, string>; state: string }[];
}

export function ruleInput(sourceId: string, patch: Record<string, unknown> = {}) {
  return {
    name: unique("Rule"),
    datasourceId: sourceId,
    query: { query: { sql: QUERY }, steps: [], variables: {} },
    reduce: { shape: "frame", function: "max" },
    condition: { op: "gt", value: 1 },
    intervalSecs: 60,
    ...patch,
  };
}

export async function rule(
  api: Api,
  sourceId: string,
  patch: Record<string, unknown> = {},
): Promise<StoredRule> {
  return body(
    await api.context.post(alerting(api, "/rules"), { data: ruleInput(sourceId, patch) }),
    "create rule",
  );
}

export async function readRule(api: Api, id: string): Promise<StoredRule> {
  return body(await api.context.get(alerting(api, `/rules/${id}`)), "read rule");
}

/** Another person's save of a rule: some fields of the stored one replaced. */
export async function changeRule(api: Api, id: string, patch: Record<string, unknown>) {
  const stored = (await readRule(api, id)) as unknown as Record<string, unknown>;
  const keep = [
    "name",
    "description",
    "runbookUrl",
    "datasourceId",
    "query",
    "rangeSecs",
    "reduce",
    "condition",
    "intervalSecs",
    "forSecs",
    "noDataState",
    "errorState",
    "labels",
    "reminderSecs",
    "contactPointIds",
    "routing",
    "version",
  ];
  const data = Object.fromEntries(
    keep.filter((key) => stored[key] !== undefined).map((key) => [key, stored[key]]),
  );
  return body<StoredRule>(
    await api.context.put(alerting(api, `/rules/${id}`), { data: { ...data, ...patch } }),
    "change rule",
  );
}

export async function untilState(api: Api, id: string, state: string): Promise<StoredRule> {
  await expect
    .poll(async () => (await readRule(api, id)).state, {
      timeout: 90_000,
      message: `the server evaluates the rule to ${state}`,
    })
    .toBe(state);
  return readRule(api, id);
}

export async function silence(
  api: Api,
  matchers: { label: string; op: string; value: string }[],
  forMs: number,
): Promise<string> {
  const { id } = await body<{ id: string }>(
    await api.context.post(alerting(api, "/silences"), {
      data: { matchers, endsAt: Date.now() + forMs, comment: unique("Maintenance") },
    }),
    "create silence",
  );
  return id;
}

export const bar = (page: Page): Locator =>
  page.getByRole("region", { name: t("common.saveBar.label"), exact: true });
export const saveButton = (page: Page): Locator =>
  bar(page).getByRole("button", { name: t("common.saveBar.save"), exact: true });
export const threshold = (page: Page): Locator =>
  page.getByLabel(t("alerting.editor.threshold"), { exact: true });

export async function openRule(page: Page, id: string): Promise<void> {
  await page.goto(`/alerting/rules/${id}/edit`);
  await expect(threshold(page)).toBeVisible();
}

/** The connection is lost for a moment and comes back; what the page reads again is in. */
export async function blip(page: Page, read: RegExp): Promise<void> {
  const again = page.waitForResponse(
    (answer) => read.test(new URL(answer.url()).pathname) && answer.request().method() === "GET",
    { timeout: 15_000 },
  );
  await page.context().setOffline(true);
  // Longer than the page needs to notice, as a real loss is.
  await page.waitForTimeout(500);
  await page.context().setOffline(false);
  await again;
  await settled(page);
}

/** Two frames: what an answer changed is drawn. */
export async function settled(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  );
}
