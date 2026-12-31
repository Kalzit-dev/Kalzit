import type { Page } from "@playwright/test";
import type { Provisioned } from "../../src/api/generated/shapes";
import type { Registration } from "../../src/auth/registrationApi";
import type { Member } from "../../src/features/admin/api";
import type { ProviderSummary, SignInOverview } from "../../src/features/admin/sso/api";
import type { AiProvider } from "../../src/features/ai/adminApi";
import type { DatasourceSummary, SourceDetails } from "../../src/features/datasources/api";
import { GUARD_NOW } from "./guard-clock";
import { type Language, t } from "./i18n";
import { expect, type World } from "./test";

/**
 * Lists of the administration with rows in them, as long as they are in a real installation. A
 * fresh server has no sign-in provider, no AI provider and no source of a plugin, so their tables
 * were empty in every check, and nobody saw that their row actions were cut off (2026-12-22). The
 * answers are given here in the UI's API types, so a change of shape fails the type check.
 */

const NOW = GUARD_NOW;
const HOUR = 3_600_000;

async function answerGet<T>(page: Page, url: RegExp, json: T): Promise<void> {
  await page.route(url, (route) =>
    route.request().method() === "GET" ? route.fulfill({ json }) : route.fallback(),
  );
}

const signIn = (
  position: number,
  kind: string,
  name: string,
  issuer: string,
  fields: Partial<ProviderSummary> = {},
): ProviderSummary => ({
  id: `provider-${position}`,
  slug: `provider-${position}`,
  kind,
  name,
  issuer,
  position,
  enabled: true,
  people: 1284,
  lastSignInAt: NOW - HOUR,
  checkedAt: NOW - 30 * HOUR,
  createAccounts: true,
  trustProviderMfa: false,
  redirectUri: `https://kalzit.example/api/auth/sso/provider-${position}/callback`,
  ...fields,
});

const SIGN_IN: SignInOverview = {
  providers: [
    signIn(
      0,
      "oidc",
      "Nordlicht Logistik Entra ID",
      "https://login.microsoftonline.example/7c1f0a52-3b9e-4b3f-9d1c-2f7a5c0e8b11/v2.0",
    ),
    signIn(1, "saml", "Partnerportal", "https://sso.partner.example/adfs/services/trust", {
      people: 37,
      checkedAt: null,
      lastSignInAt: null,
    }),
    signIn(2, "ldap", "Active Directory Zentrale", "ldaps://dc01.nordlicht-logistik.example:636", {
      flavor: "ad",
      people: 412,
    }),
    signIn(3, "oidc", "Keycloak (Test)", "https://keycloak.example/realms/kalzit", {
      enabled: false,
      people: 4,
    }),
  ],
  accounts: 1740,
  viaProviders: 1696,
  redirectBase: "https://kalzit.example/api/auth/sso/",
  samlBase: "https://kalzit.example/api/auth/saml/",
};

/** Administration > Sign-in with four providers. */
export async function openSignInProviders(
  page: Page,
  _world: World,
  language: Language,
): Promise<void> {
  await answerGet(page, /\/api\/admin\/sign-in$/, SIGN_IN);
  await page.goto("/admin/server/signin");
  await expect(
    page.getByRole("button", {
      name: t("sso.providers.menu", { name: "Active Directory Zentrale" }, language),
    }),
  ).toBeVisible();
}

const aiProvider = (
  id: string,
  name: string,
  kind: string,
  baseUrl: string,
  model: string,
  fields: Partial<AiProvider> = {},
): AiProvider => ({
  id,
  scope: "server",
  name,
  kind,
  baseUrl,
  model,
  isDefault: false,
  tokenLimitField: "max_tokens",
  apiKeySet: true,
  leavesOwnNetwork: true,
  leavesOwnNetworkEstimated: true,
  createdAt: NOW - 900 * HOUR,
  updatedAt: NOW - 90 * HOUR,
  lastTest: { ok: true, at: NOW - 2 * HOUR },
  ...fields,
});

const AI_PROVIDERS = [
  aiProvider(
    "ai-1",
    "Rechenzentrum Nord",
    "openai",
    "https://litellm.rechenzentrum.nordlicht-logistik.example:4000/v1",
    "llama-3.3-70b-instruct-q8_0",
    { isDefault: true, leavesOwnNetwork: false, tlsSkipVerify: true },
  ),
  aiProvider(
    "ai-2",
    "Cloud-Anbieter Europa",
    "openai",
    "https://api.eu-central.ai-provider.example/v1",
    "large-2026-10-instruct",
  ),
  aiProvider(
    "ai-3",
    "Ollama",
    "openai",
    "http://localhost:11434/v1",
    "qwen3:30b-a3b-instruct-q4_K_M",
    { leavesOwnNetwork: false, leavesOwnNetworkEstimated: false },
  ),
];

/** Administration > AI of the server with three providers. */
export async function openAiProviders(
  page: Page,
  _world: World,
  language: Language,
): Promise<void> {
  await answerGet(page, /\/api\/admin\/ai\/providers$/, { items: AI_PROVIDERS });
  await page.goto("/admin/server/ai");
  await expect(
    page.getByRole("button", {
      name: t("ai.admin.providers.editNamed", { name: "Ollama" }, language),
    }),
  ).toBeVisible();
}

/** A source as the server lists it: its details beside its name, not in a part of their own. */
type ListedSource = Omit<DatasourceSummary, "details"> & Partial<SourceDetails>;

const PLUGIN_KIND = "de.basaltlabs.warehouse";
export const PLUGIN_SOURCE = "Hochregallager Nord (Plugin)";
/** A name as people give them, which two lines of the name column hold at 1280 px. */
export const LONG_SOURCE = "Bestellungen der Filialen in Bayern, Hessen und Sachsen";

/** The world's source with a day of latency, and beside it one of a plugin, slow and unshared. */
async function filledSources(page: Page, world: World): Promise<void> {
  await page.route(/\/api\/orgs\/[^/]+\/datasource-kinds$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { items: unknown[] };
    body.items.push({
      kind: PLUGIN_KIND,
      name: "Lagerverwaltung",
      shapes: ["frame"],
      hintKey: "datasources.kinds.plugin.hint",
      settings: [],
      plugin: { plugin: PLUGIN_KIND, version: "1.4.0", publisher: "Basalt Labs Software GmbH" },
    });
    return route.fulfill({ json: body });
  });
  await page.route(/\/api\/orgs\/[^/]+\/datasources(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as { items: ListedSource[] };
    const own = body.items.find((item) => item.id === world.sourceId);
    if (own === undefined) return route.fulfill({ json: body });
    const details: SourceDetails = {
      latency: Array.from({ length: 24 }, (_, hour) => ({
        at: NOW - (24 - hour) * HOUR,
        ms: 900 + (hour % 5) * 160,
      })),
      lastTest: { ok: true, warnings: [], testedAt: NOW - HOUR, latencyMs: 1284 },
      lastUsedAt: NOW - HOUR,
      usedIn: 128,
      updatedAt: NOW - 50 * HOUR,
      updatedBy: "Aleksandra Wojciechowska-Brandstetter",
      teams: [],
    };
    Object.assign(own, details);
    body.items = [
      own,
      {
        ...own,
        id: "plugin-source",
        name: PLUGIN_SOURCE,
        kind: PLUGIN_KIND,
        isDefault: false,
        address: "https://lagerverwaltung.nord.nordlicht-logistik.example:8443",
      },
      { ...own, id: "long-source", name: LONG_SOURCE, isDefault: false },
      ...body.items.filter((item) => item !== own),
    ];
    return route.fulfill({ json: body });
  });
}

/** The data source list with a plugin's source in it, no side panel open. */
export async function openSourceList(page: Page, world: World, _language: Language): Promise<void> {
  await filledSources(page, world);
  await page.goto("/data-sources");
  await expect(page.getByRole("row").filter({ hasText: PLUGIN_SOURCE })).toBeVisible();
}

/** The same list with the side panel open on the world's source. */
export async function openSourceDetails(
  page: Page,
  world: World,
  language: Language,
): Promise<void> {
  await openSourceList(page, world, language);
  const button = page.getByRole("button", {
    name: t("datasources.detailsNamed", { name: world.sourceName }, language),
    exact: true,
  });
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
}

const member = (
  position: number,
  name: string,
  email: string,
  fields: Partial<Member> = {},
): Member => ({
  userId: `member-${position}`,
  name,
  email,
  role: "editor",
  joinedAt: NOW - 900 * HOUR,
  signInProvider: null,
  lastActiveAt: NOW - 20 * HOUR,
  secondFactor: { methods: [], required: false, lockedUntil: null },
  teams: [],
  joinedBy: "direct",
  ...fields,
});

const MEMBERS = [
  member(1, "Aleksandra Wojciechowska-Brandstetter", "aleksandra.wojciechowska@nordlicht.example", {
    teams: ["Vertrieb Nord und Süd", "Lagerlogistik", "Datenplattform", "Bereitschaft"],
    signInProvider: "Nordlicht Logistik Entra ID",
  }),
  member(2, "Lena Lang", "lena.lang@nordlicht.example", { lastActiveAt: NOW - 11 * 60_000 }),
  member(3, "Rita Reader", "rita.reader@nordlicht.example", {
    role: "viewer",
    teams: ["Vertrieb Nord und Süd"],
    lastActiveAt: NOW - 800 * HOUR,
  }),
];

const REQUESTS: Registration[] = ["Konstantin Achterberg", "Mia Okafor"].map((name, position) => ({
  id: `request-${position}`,
  email: `${name.toLowerCase().replace(" ", ".")}@nordlicht-logistik.example`,
  name,
  status: "pending",
  orgId: null,
  role: null,
  createdAt: NOW - 30 * HOUR,
  expiresAt: NOW + 300 * HOUR,
  confirmedAt: NOW - 29 * HOUR,
}));

async function answerMembers(page: Page): Promise<void> {
  await answerGet(page, /\/api\/orgs\/[^/]+\/members(\?.*)?$/, {
    items: MEMBERS,
    nextCursor: null,
  });
  await answerGet(page, /\/api\/admin\/registrations(\?.*)?$/, { items: REQUESTS });
}

/** Administration > Members with people in teams. */
export async function openMembers(page: Page, _world: World, language: Language): Promise<void> {
  await answerMembers(page);
  await page.goto("/admin/org/members");
  await expect(
    page.getByRole("button", { name: t("admin.members.moreFor", { name: "Lena Lang" }, language) }),
  ).toBeVisible();
}

/** The requests from self-registration, the list beside the members. */
export async function openRequests(page: Page): Promise<void> {
  await answerMembers(page);
  await page.goto("/admin/org/members#requests");
  await expect(page.getByRole("row").filter({ hasText: "Mia Okafor" })).toBeVisible();
}

const RESOURCES: Provisioned[] = [
  ["dashboard", "Umsatz der Regionen", "dashboards/vertrieb/umsatz-der-regionen.json"],
  ["datasource", "Lagerbestand", "datasources/lagerbestand.yaml"],
  ["alertRule", "Umsatz zu hoch", "alerts/vertrieb/umsatz-zu-hoch.yaml"],
].map(([kind, name, path], position) => ({
  set: position === 0 ? "vertrieb-nord" : "lagerlogistik",
  kind: kind as Provisioned["kind"],
  uid: `uid-${position}`,
  resourceId: `resource-${position}`,
  name: name as string,
  path: path as string,
  checksum: "0".repeat(64),
  appliedBy: "Olga Owner",
  unlockedAt: null,
  unlockedBy: null,
  drifted: false,
  missing: false,
  appliedAt: NOW - 50 * HOUR,
}));

/** Administration > Provisioning with resources of two sets, each as in its file. */
export async function openManagedResources(
  page: Page,
  _world: World,
  _language: Language,
): Promise<void> {
  await answerGet(page, /\/api\/orgs\/[^/]+\/provisioning\/resources$/, { items: RESOURCES });
  await page.goto("/admin/org/provisioning");
  await expect(page.getByRole("row").filter({ hasText: "Lagerbestand" })).toBeVisible();
}
