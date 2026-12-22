import type { Page } from "@playwright/test";
import { Api } from "../support/api";
import { t } from "../support/i18n";
import { expect, type World } from "../support/test";
import { type Extras, SWEEP_PAGES, type SweepPage, seedExtras } from "./pages";

/**
 * Addresses of the router that only the sweep opens: the starts of the settings, the pages every
 * member may read, and one organization, team, role and person as a server admin sees them. They
 * are no part of SWEEP_PAGES, whose names are also the pictures of the visual suite and the
 * entries of the guards' known lists.
 */

/** What these pages name besides the seeded extras. */
export interface MoreExtras extends Extras {
  orgId: string;
  userId: string;
}

export interface FullPage extends Omit<SweepPage, "path"> {
  path: (world: World, extras: MoreExtras) => string;
}

export async function seedMore(world: World): Promise<MoreExtras> {
  const extras = await seedExtras(world);
  const owner = await Api.owner();
  try {
    const me = (await (await owner.context.get("/api/me")).json()) as { id: string };
    return { ...extras, orgId: owner.orgId, userId: me.id };
  } finally {
    await owner.dispose();
  }
}

async function anyHeading(page: Page): Promise<void> {
  await expect(page.locator("main h1, main h2").first()).toBeVisible();
}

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
  { name: "members, read only", path: () => "/members", ready: anyHeading },
  { name: "teams, read only", path: () => "/teams", ready: anyHeading },
  { name: "team, read only", path: (_w, x) => `/teams/${x.teamId}`, ready: anyHeading },
  { name: "server usage", path: () => "/admin/server/usage", ready: anyHeading },
  { name: "user", path: (_w, x) => `/admin/server/users/${x.userId}`, ready: anyHeading },
  { name: "organization", path: (_w, x) => organization(x), ready: anyHeading },
  ...ORGANIZATION_TABS.map((tab) => ({
    name: `organization, ${tab}`,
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

/** Every page the sweep opens. */
export const ALL_PAGES: readonly FullPage[] = [...SWEEP_PAGES, ...MORE_PAGES];
