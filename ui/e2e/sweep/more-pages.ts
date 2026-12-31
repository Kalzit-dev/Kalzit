import type { Page } from "@playwright/test";
import { HANDBOOK_PAGES } from "../../src/handbook/catalog";
import { Api, unique } from "../support/api";
import { type Language, t } from "../support/i18n";
import { REPORTING } from "../support/sweep-mode";
import { expect, type World } from "../support/test";
import { type Extras, type RuleTiming, SWEEP_PAGES, type SweepPage, seedExtras } from "./pages";

/**
 * Addresses of the router that only the sweep opens: the starts of the settings, the pages every
 * member may read, one organization, team, role and person as a server admin sees them, and the
 * handbook. They are no part of SWEEP_PAGES, whose names are also the pictures of the visual
 * suite and the entries of the guards' known lists.
 */

/**
 * An editor: reads the members and the teams (a viewer may not) and manages nothing, with a
 * language of their own.
 */
export interface Reader {
  email: string;
  password: string;
}

/** What these pages name besides the seeded extras. */
export interface MoreExtras extends Extras {
  orgId: string;
  userId: string;
  readers: Record<Language, Reader>;
  /** A service account without tokens, for the dialog that makes one. */
  serviceAccount: string;
}

export interface FullPage extends Omit<SweepPage, "path"> {
  path: (world: World, extras: MoreExtras) => string;
  /** Opened as a member who manages nothing: anyone else is sent on to another page. */
  as?: "reader";
}

export async function seedMore(
  world: Pick<World, "sourceId" | "dashboardId">,
  ruleTiming?: RuleTiming,
): Promise<MoreExtras> {
  const extras = await seedExtras(world, ruleTiming);
  const owner = await Api.owner();
  const reader = async (name: string, language: Language): Promise<Reader> => {
    const { email, password } = await owner.createMember(unique(name), "editor");
    const own = await Api.signIn(email, password);
    try {
      const answer = await own.context.patch("/api/me/preferences", { data: { language } });
      expect(answer.ok(), await answer.text()).toBe(true);
    } finally {
      await own.dispose();
    }
    return { email, password };
  };
  try {
    const me = (await (await owner.context.get("/api/me")).json()) as { id: string };
    const readers = { en: await reader("Rita Reader", "en"), de: await reader("Lena Lang", "de") };
    // Lowercase letters, digits and hyphens only.
    const serviceAccount = unique("export").replace(" ", "-");
    const made = await owner.context.post(`/api/orgs/${owner.orgId}/service-accounts`, {
      data: { name: serviceAccount, role: "viewer" },
    });
    expect(made.ok(), await made.text()).toBe(true);
    return { ...extras, orgId: owner.orgId, userId: me.id, readers, serviceAccount };
  } finally {
    await owner.dispose();
  }
}

async function anyHeading(page: Page): Promise<void> {
  await expect(page.locator("main h1, main h2").first()).toBeVisible();
}

/** The page with this message as a heading. */
const titled =
  (key: string): FullPage["ready"] =>
  async (page, _world, language) => {
    const name = t(key, {}, language);
    await expect(page.getByRole("heading", { name, exact: true }).first()).toBeVisible();
  };

const organization = (x: MoreExtras) => `/admin/server/organizations/${x.orgId}`;
const ORGANIZATION_TABS = ["members", "teams", "roles", "settings", "quotas", "audit"] as const;

/** Without a valid token every public address shows the one neutral page. */
const unavailable: FullPage["ready"] = async (page, _world, language) => {
  await expect(
    page.getByRole("heading", { name: t("sharing.viewer.unavailable", {}, language) }),
  ).toBeVisible();
};

const MORE_PAGES: readonly FullPage[] = [
  { name: "account start", path: () => "/account", ready: anyHeading },
  { name: "organization start", path: () => "/admin/org", ready: anyHeading },
  { name: "server start", path: () => "/admin/server", ready: anyHeading },
  { name: "earlier settings address", path: () => "/settings/no-such-section", ready: anyHeading },
  {
    name: "members, read only",
    path: () => "/members",
    as: "reader",
    ready: titled("admin.members.title"),
  },
  {
    name: "teams, read only",
    path: () => "/teams",
    as: "reader",
    ready: titled("admin.teams.title"),
  },
  {
    name: "team, read only",
    path: (_w, x) => `/teams/${x.teamId}`,
    as: "reader",
    ready: anyHeading,
  },
  // Grafana's address of a dashboard, by the dashboard's own id, and one nobody knows.
  { name: "Grafana address", path: (w) => `/d/${w.dashboardId}`, ready: anyHeading },
  { name: "Grafana address, unknown", path: () => "/d/no-such-uid/a-name", ready: anyHeading },
  { name: "server usage", path: () => "/admin/server/usage", ready: anyHeading },
  { name: "user", path: (_w, x) => `/admin/server/users/${x.userId}`, ready: anyHeading },
  { name: "organization", path: (_w, x) => organization(x), ready: anyHeading },
  ...ORGANIZATION_TABS.map((tab) => ({
    name: `organization tab ${tab}`,
    path: (_w: World, x: MoreExtras) => `${organization(x)}?tab=${tab}`,
    ready: anyHeading,
  })),
  {
    name: "organization team",
    path: (_w, x) => `${organization(x)}/teams/${x.teamId}`,
    ready: anyHeading,
  },
  {
    name: "organization role",
    path: (_w, x) => `${organization(x)}/roles/${x.roleId}`,
    ready: anyHeading,
  },
  {
    name: "test sign-in, done",
    path: () => "/anmelden/sso-test",
    signedOut: true,
    // The page closes its window, which the administration opened for the test.
    prepare: async (page) => {
      await page.addInitScript(() => {
        window.close = () => undefined;
      });
    },
    ready: async (page, _world, language) => {
      const name = t("access.ssoTest.title", {}, language);
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    },
  },
  // The graph behind a valid link needs a graph database, which the sweep's server has none of.
  {
    name: "public exploration unavailable",
    path: () => "/public/explorations/no-such-token",
    signedOut: true,
    ready: unavailable,
  },
  {
    name: "public exploration snapshot unavailable",
    path: () => "/public/exploration-snapshots/no-such-token",
    signedOut: true,
    ready: unavailable,
  },
];

/** What the name of an article's page begins with; the overview is the handbook's first. */
export const HANDBOOK = "handbook: ";
export const HANDBOOK_FIRST = `${HANDBOOK}overview`;

const handbook: readonly FullPage[] = HANDBOOK_PAGES.map(({ slug }) => ({
  name: `${HANDBOOK}${slug}`,
  path: () => `/handbook/${slug}`,
  ready: async (page) => {
    // The title stands alone until the article arrived.
    await expect(page.locator("#hb-article h1")).toBeVisible();
    const text = page.locator("#hb-article > :is(p, ul, ol, section, div, h2):not(.hb-note)");
    await expect(text.first()).toBeVisible();
  },
}));

/** The name of a page's files. */
export const fileName = (name: string) => name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

/** Pictures and the guards' results are files named after the page: two alike would be one. */
function ownFiles(pages: readonly FullPage[]): readonly FullPage[] {
  const files = new Map<string, string>();
  for (const { name } of pages) {
    const file = fileName(name);
    const other = files.get(file);
    if (other !== undefined) throw new Error(`"${other}" and "${name}" share the file ${file}`);
    files.set(file, name);
  }
  return pages;
}

/** Every page the sweep opens. */
export const ALL_PAGES = ownFiles([...SWEEP_PAGES, ...MORE_PAGES, ...handbook]);

/** The pages a page guard walks: in the sweep every page, else the ones its known list holds. */
export const GUARD_PAGES: readonly FullPage[] = REPORTING ? ALL_PAGES : SWEEP_PAGES;

/**
 * Where a page ends that is reached from another address: by a click, or because the address only
 * leads on. Every other page has to end where it was opened.
 */
const ENDS: Readonly<Record<string, RegExp>> = {
  "panel editor": /^\/dashboards\/[^/]+\/panels\/[^/]+\/edit$/,
  "trace panel editor": /^\/dashboards\/[^/]+\/panels\/[^/]+\/edit$/,
  "dashboard settings": /^\/dashboards\/[^/]+\/settings$/,
  "Grafana address": /^\/dashboards\/[^/]+$/,
  "Grafana address, unknown": /^\/dashboards$/,
  "account start": /^\/account\/[^/]+$/,
  // The section opened last, else the first one.
  administration: /^\/admin\/(?:org|server)\/[^/]+$/,
  "organization start": /^\/admin\/org\/[^/]+$/,
  "server start": /^\/admin\/server\/[^/]+$/,
  "earlier settings address": /^\/(?:account|admin\/(?:org|server))\/[^/]+$/,
};

/**
 * On a phone the settings list and a section are two pages: a start address stays on its list, and
 * the search stands there, a step back from the section.
 */
const PHONE_ENDS: Readonly<Record<string, RegExp>> = {
  "account start": /^\/account$/,
  administration: /^\/admin$/,
  "organization start": /^\/admin\/org$/,
  "server start": /^\/admin\/server$/,
  "earlier settings address": /^\/admin$/,
  "settings search": /^\/admin\/server$/,
};

/** Where a Grafana address stands or ends when the server does not say which dashboard it is. */
const GRAFANA_UNANSWERED = /^\/(?:d\/.+|dashboards(?:\/[^/]+)?)$/;

/** The pages whose subject is that something is not there. */
const SHOWS_ERROR: ReadonlySet<string> = new Set([
  "page not found",
  "app unavailable",
  "public link unavailable",
  "public exploration unavailable",
  "public exploration snapshot unavailable",
]);
export const mayShowError = (name: string) => SHOWS_ERROR.has(name);

const clean = (path: string) => (path.split(/[?#]/)[0] ?? "").replace(/(.)\/$/, "$1");

/**
 * Whether the page ended where it should, given the address it was opened at; `answered` is false
 * when the server's answers are held back, refused or failing.
 */
export function endedRight(
  name: string,
  path: string,
  url: string,
  { answered = true, phone = false } = {},
): boolean {
  if (!answered && name.startsWith("Grafana address")) return GRAFANA_UNANSWERED.test(clean(url));
  const ends = (phone ? PHONE_ENDS[name] : undefined) ?? ENDS[name];
  return ends?.test(clean(url)) ?? clean(path) === clean(url);
}

/** Records that exist nowhere, to name the addresses without a server. */
const NOWHERE: { world: World; extras: MoreExtras } = {
  world: {
    sourceId: "s",
    sourceName: "",
    dashboardId: "d",
    dashboardTitle: "",
    managedDashboardId: "m",
  },
  extras: {
    teamId: "t",
    roleId: "r",
    ruleId: "a",
    contactPointId: "c",
    policyId: "p",
    rootPolicyId: "p0",
    analysisId: "e",
    playlistId: "l",
    reportId: "b",
    publicToken: "k",
    snapshotToken: "n",
    snapshotId: "o",
    importedDashboardId: "i",
    tempoSourceId: "u",
    traceDashboardId: "v",
    orgId: "g",
    userId: "h",
    readers: { en: { email: "", password: "" }, de: { email: "", password: "" } },
    serviceAccount: "",
  },
};

/** The addresses the sweep opens, or ends at after a click, with stand-ins for the records. */
export const knownAddresses = (): string[] => [
  ...ALL_PAGES.map((page) => page.path(NOWHERE.world, NOWHERE.extras)),
  // Reached from another page (Edit, then the panel's menu or the toolbar), not by address.
  "/dashboards/d/panels/p1/edit",
  "/dashboards/d/settings",
];

/** The pages a run narrowed to some names (KALZIT_SWEEP_PAGES) opens. */
export const asked = (name: string) =>
  new RegExp(process.env.KALZIT_SWEEP_PAGES ?? "", "i").test(name);

/**
 * The pages by address, each address once: what only a click opens says nothing new to the walks
 * as other people and under other answers. An address every page prepares keeps its preparation.
 * Of the handbook one article: the others are the same page with another text.
 */
export function pagesByAddress(
  world: World = NOWHERE.world,
  extras: MoreExtras = NOWHERE.extras,
): { page: FullPage; path: string }[] {
  const paths = new Map<string, FullPage>();
  const wanted = ALL_PAGES.filter(
    ({ name }) => asked(name) && (!name.startsWith(HANDBOOK) || name === HANDBOOK_FIRST),
  );
  for (const prepared of [false, true]) {
    for (const page of wanted) {
      if ((page.prepare !== undefined) !== prepared) continue;
      const path = page.path(world, extras);
      if (!paths.has(path)) paths.set(path, page);
    }
  }
  return [...paths].map(([path, page]) => ({ page, path }));
}
