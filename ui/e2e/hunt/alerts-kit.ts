import { join } from "node:path";
import type { APIResponse, Locator, Page } from "@playwright/test";
import { type Api, fixturesDir, unique } from "../support/api";
import { t } from "../support/i18n";
import { type ConsoleGuard, expect } from "../support/test";

/** Seeds and shorthands of the hunt through alerting and reports. */

export const QUERY = "SELECT 'Nord' AS region, 5 AS amount UNION ALL SELECT 'West', 7";
/** No text column: the only label of the instance is the one the server adds. */
export const PLAIN_QUERY = "SELECT 5 AS amount";

/** The hunt provokes refused and lost requests; the browser logs each one. */
export function quiet(guard: ConsoleGuard): void {
  guard.allow(/Failed to load resource|ERR_|status of/);
}

export async function body<T>(answer: APIResponse, what: string): Promise<T> {
  expect(answer.ok(), `${what}: ${answer.status()} ${await answer.text()}`).toBe(true);
  return (await answer.json()) as T;
}

export const alerting = (api: Api, path: string) => `/api/orgs/${api.orgId}/alerting${path}`;
export const reports = (api: Api, path = "") => `/api/orgs/${api.orgId}/reports${path}`;

export async function optIn(api: Api, id: string): Promise<void> {
  await body(
    await api.context.put(`/api/orgs/${api.orgId}/datasources/${id}/alerting`, {
      data: { enabled: true },
    }),
    "opt in",
  );
}

export async function source(api: Api, name = unique("Jagd Quelle")): Promise<string> {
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
    name: unique("Jagd Regel"),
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
      data: { matchers, endsAt: Date.now() + forMs, comment: unique("Jagd Wartung") },
    }),
    "create silence",
  );
  return id;
}

export async function webhook(api: Api, name = unique("Jagd Webhook")) {
  return body<{ id: string; version: number }>(
    await api.context.post(alerting(api, "/contact-points"), {
      data: { name, kind: "webhook", language: "en", url: "http://127.0.0.1:9/kalzit" },
    }),
    "create contact point",
  );
}

export async function points(api: Api) {
  const { items } = await body<{ items: { id: string; name: string; version: number }[] }>(
    await api.context.get(alerting(api, "/contact-points")),
    "contact points",
  );
  return items;
}

export async function rename(api: Api, id: string, name: string): Promise<void> {
  const point = (await points(api)).find((each) => each.id === id);
  await body(
    await api.context.put(alerting(api, `/contact-points/${id}`), {
      data: {
        name,
        kind: "webhook",
        language: "en",
        url: "http://127.0.0.1:9/kalzit",
        version: point?.version,
      },
    }),
    "rename contact point",
  );
}

export interface StoredPolicy {
  id: string;
  name: string;
  isRoot: boolean;
  version: number;
  parentId: string | null;
  matchers: unknown[];
}

export async function policies(api: Api): Promise<StoredPolicy[]> {
  return (
    await body<{ items: StoredPolicy[] }>(
      await api.context.get(alerting(api, "/policies")),
      "policies",
    )
  ).items;
}

export async function policy(api: Api, name = unique("Jagd Richtlinie")): Promise<StoredPolicy> {
  const root = (await policies(api)).find((each) => each.isRoot);
  return body(
    await api.context.post(alerting(api, "/policies"), {
      data: {
        parentId: root?.id,
        name,
        matchers: [{ label: "team", op: "=", value: unique("t").replace(/\W/g, "_") }],
      },
    }),
    "create policy",
  );
}

export async function renamePolicy(api: Api, id: string, name: string): Promise<void> {
  const stored = (await policies(api)).find((each) => each.id === id);
  await body(
    await api.context.put(alerting(api, `/policies/${id}`), {
      data: { name, matchers: stored?.matchers, version: stored?.version },
    }),
    "rename policy",
  );
}

export interface StoredReport {
  id: string;
  name: string;
  description: string;
  version: number;
  nextRunAt: number | null;
  timeZone: string;
  schedule: { kind: string; time?: string; weekdays?: string[]; day?: number };
  variables: Record<string, unknown>;
  paused: boolean;
}

export async function report(
  api: Api,
  dashboardId: string,
  patch: Record<string, unknown> = {},
): Promise<StoredReport> {
  const person = await api.createMember(unique("Rita Jagd"), "viewer");
  return body(
    await api.context.post(reports(api), {
      data: {
        name: unique("Jagd Bericht"),
        dashboardId,
        schedule: { kind: "daily", time: "06:30" },
        timeZone: "Europe/Berlin",
        formats: ["pdf"],
        language: "en",
        recipients: [{ userId: person.id }],
        ...patch,
      },
    }),
    "create report",
  );
}

export async function readReport(api: Api, id: string): Promise<StoredReport> {
  return body(await api.context.get(reports(api, `/${id}`)), "read report");
}

/** Another person's save of a report. */
export async function changeReport(api: Api, id: string, patch: Record<string, unknown>) {
  const stored = (await readReport(api, id)) as unknown as Record<string, unknown> & {
    recipients: { userId?: string }[];
  };
  const keep = [
    "name",
    "description",
    "dashboardId",
    "variables",
    "schedule",
    "timeZone",
    "formats",
    "language",
    "paused",
    "version",
  ];
  const data = Object.fromEntries(keep.map((key) => [key, stored[key]]));
  return body<StoredReport>(
    await api.context.put(reports(api, `/${id}`), {
      data: {
        ...data,
        recipients: stored.recipients.map((each) => ({ userId: each.userId })),
        ...patch,
      },
    }),
    "change report",
  );
}

export const bar = (page: Page): Locator =>
  page.getByRole("region", { name: t("common.saveBar.label"), exact: true });
export const saveButton = (page: Page): Locator =>
  bar(page).getByRole("button", { name: t("common.saveBar.save"), exact: true });
export const nameField = (page: Page): Locator =>
  page.getByLabel(t("alerting.editor.name"), { exact: true });
export const threshold = (page: Page): Locator =>
  page.getByLabel(t("alerting.editor.threshold"), { exact: true });

export async function openRule(page: Page, id: string): Promise<void> {
  await page.goto(`/alerting/rules/${id}/edit`);
  await expect(threshold(page)).toBeVisible();
}

/** The confirmation of a save lies over the bar's buttons (ALERTS-12): out of the way first. */
export async function clearToasts(page: Page): Promise<void> {
  const close = page.locator(".toaster .toast__close");
  for (let i = 0; i < 5 && (await close.count()) > 0; i += 1) {
    await close.first().click({ timeout: 2_000 }).catch(() => undefined);
  }
}

/** The connection is lost for a moment and comes back. */
export async function blip(page: Page): Promise<void> {
  await page.context().setOffline(true);
  await page.waitForTimeout(500);
  await page.context().setOffline(false);
  await page.waitForTimeout(3_000);
}

/** Mulberry32: a random series that a seed repeats. */
export function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
