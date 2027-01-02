import type { APIRequestContext, Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { selectOption, selectOptionsOf } from "./support/select";
import { expect, test } from "./support/test";

/**
 * The access dialog of a dashboard folder (reported crash, 0.8.8): it opens from the folder's
 * header on the dashboards page, on a loaded page and after other dialogs filled the shared query
 * cache, for the organization's owner, an admin and a custom role that manages folder access,
 * with more teams than one page of the pickers holds. The console guard (support/test.ts) fails a
 * test on any uncaught error or console error, so a crash cannot pass by looking right.
 */

/** More than the 200 a picker page holds (MAX_PAGE_SIZE), so "Show more" is needed. */
const TEAMS = 205;

function teamName(index: number): string {
  return `Team ${String(index).padStart(3, "0")}`;
}

interface Person {
  email: string;
  password: string;
}

interface OrgWithFolders {
  owner: Person;
  admin: Person;
  folderManager: Person;
  /** Manages who may use folders, without the right to change them. */
  accessManager: Person;
  parent: { id: string; name: string };
  child: { id: string; name: string };
  grantedTeam: string;
}

function person(name: string): Person & { name: string } {
  return {
    name,
    email: `${name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@kalzit.test`,
    password: `pw-${Math.random().toString(36).slice(2)}-e2e`,
  };
}

async function ok<T>(answer: Awaited<ReturnType<APIRequestContext["post"]>>): Promise<T> {
  expect(answer.ok(), await answer.text()).toBe(true);
  return (await answer.json()) as T;
}

/**
 * An organization of its own (no other test's teams or grants interfere): an owner, an admin, a
 * member with a custom role that may manage folder access, many teams, and a folder with a
 * subfolder, the parent with a team's grant that the subfolder inherits.
 */
async function orgWithFolders(): Promise<OrgWithFolders> {
  const server = await Api.owner();
  const owner = person(unique("Olga Ordner"));
  const admin = person(unique("Adam Admin"));
  const folderManager = person(unique("Frieda Freigabe"));
  const accessManager = person(unique("Rita Rechte"));
  const accounts: Record<string, string> = {};
  for (const account of [owner, admin, folderManager, accessManager]) {
    const user = await ok<{ id: string }>(
      await server.context.post("/api/admin/users", {
        data: { name: account.name, email: account.email, password: account.password },
      }),
    );
    accounts[account.email] = user.id;
  }
  await ok(
    await server.context.post("/api/admin/orgs", {
      data: { name: unique("Ordnerwerk"), ownerUserId: accounts[owner.email] },
    }),
  );
  await server.dispose();

  const api = await Api.signIn(owner.email, owner.password);
  const org = (path: string) => `/api/orgs/${api.orgId}${path}`;
  try {
    const role = await ok<{ id: string }>(
      await api.context.post(org("/roles"), {
        data: {
          name: unique("Ordnerpflege"),
          description: "Manages folders and who may use them.",
          permissions: ["dashboards:read", "folders:read", "folders:write", "folders:permissions"],
        },
      }),
    );
    const accessRole = await ok<{ id: string }>(
      await api.context.post(org("/roles"), {
        data: {
          name: unique("Ordnerrechte"),
          description: "Manages who may use folders.",
          permissions: ["dashboards:read", "folders:read", "folders:permissions"],
        },
      }),
    );
    await ok(
      await api.context.post(org("/members"), { data: { email: admin.email, role: "admin" } }),
    );
    await ok(
      await api.context.post(org("/members"), {
        data: { email: accessManager.email, role: accessRole.id },
      }),
    );
    await ok(
      await api.context.post(org("/members"), {
        data: { email: folderManager.email, role: role.id },
      }),
    );
    let grantedTeam = "";
    let grantedTeamId = "";
    for (let index = 0; index < TEAMS; index += 1) {
      const name = teamName(index);
      const id = await api.createTeam(name, []);
      if (index === 0) {
        grantedTeam = name;
        grantedTeamId = id;
      }
    }
    const parent = { name: unique("Finanzen"), id: "" };
    parent.id = (
      await ok<{ id: string }>(
        await api.context.post(org("/folders"), { data: { name: parent.name, parentId: null } }),
      )
    ).id;
    const child = { name: unique("Quartale"), id: "" };
    child.id = (
      await ok<{ id: string }>(
        await api.context.post(org("/folders"), {
          data: { name: child.name, parentId: parent.id },
        }),
      )
    ).id;
    await ok(
      await api.context.post(org("/grants"), {
        data: {
          subjectType: "team",
          subjectId: grantedTeamId,
          resourceType: "folder",
          resourceId: parent.id,
          level: "edit",
        },
      }),
    );
    return { owner, admin, folderManager, accessManager, parent, child, grantedTeam };
  } finally {
    await api.dispose();
  }
}

/** Opens the access dialog from the shown folder's header and waits until it has loaded. */
async function openFolderAccess(page: Page, folder: { name: string }) {
  await page.getByRole("button", { name: t("dashboards.access"), exact: true }).click();
  const dialog = page.getByRole("dialog", { name: t("admin.access.title", { name: folder.name }) });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: t("admin.access.listLabel") })).toBeVisible();
  return dialog;
}

async function closeDialog(page: Page, dialog: ReturnType<Page["getByRole"]>) {
  await dialog.getByRole("button", { name: t("admin.common.close"), exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("main")).toBeVisible();
}

/** Picks each kind of subject in turn; the team picker pages through every team. */
async function pickEverySubject(dialog: ReturnType<Page["getByRole"]>) {
  const type = dialog.getByLabel(t("admin.access.subjectType"));
  await expect(dialog.getByLabel(t("admin.subject.user"), { exact: true })).toBeVisible();
  await selectOption(type, "team");
  const teams = dialog.getByLabel(t("admin.subject.team"), { exact: true });
  await expect(teams).toBeVisible();
  await dialog.getByRole("button", { name: t("admin.common.showMore") }).click();
  await expect(dialog.getByRole("button", { name: t("admin.common.showMore") })).toHaveCount(0);
  await expect(await selectOptionsOf(teams)).toHaveCount(TEAMS);
  await selectOption(teams, { label: teamName(TEAMS - 1) });
  await selectOption(type, "role");
  await expect(dialog.getByLabel(t("admin.subject.role"), { exact: true })).toBeVisible();
  await selectOption(type, "user");
  await expect(dialog.getByLabel(t("admin.subject.user"), { exact: true })).toBeVisible();
}

test("the folder access dialog opens on a loaded page, for a subfolder and its parent", async ({
  pageAs,
}) => {
  const world = await orgWithFolders();
  const page = await pageAs(world.owner.email, world.owner.password);

  // Straight to the subfolder: nothing else has filled the query cache.
  await page.goto(`/dashboards?folder=${world.child.id}`);
  let dialog = await openFolderAccess(page, world.child);
  // The parent's grant applies here too, but is listed on the parent only.
  await expect(dialog.getByText(t("admin.access.none"))).toBeVisible();
  await pickEverySubject(dialog);
  await closeDialog(page, dialog);

  // The parent, picked in the folder tree.
  const tree = page.getByRole("navigation", { name: t("dashboards.folders.label") });
  await tree.getByRole("treeitem", { name: new RegExp(world.parent.name) }).click();
  dialog = await openFolderAccess(page, world.parent);
  await expect(dialog.getByRole("list", { name: t("admin.access.listLabel") })).toContainText(
    world.grantedTeam,
  );
  await closeDialog(page, dialog);
});

test("the folder access dialog opens after the invitation, team and member pickers", async ({
  pageAs,
}) => {
  const world = await orgWithFolders();
  const page = await pageAs(world.owner.email, world.owner.password);

  // The invitation dialog loads the team picker into the shared cache (the crash of #690).
  await page.goto("/admin/org/members");
  await page.getByRole("button", { name: t("admin.invitations.invite"), exact: true }).click();
  const invite = page.getByRole("dialog", { name: t("admin.invitations.dialogTitle") });
  await expect(invite.getByLabel(t("admin.invitations.team"), { exact: true })).toBeVisible();
  await closeDialog(page, invite);

  // A team's "Add member" asks for those who may join, next to the dialog's own user picker.
  await page.goto("/admin/org/teams");
  // The list shows the newest team first.
  await page.getByRole("link", { name: teamName(TEAMS - 1), exact: true }).click();
  await page.getByRole("button", { name: t("admin.teams.addMember") }).click();
  const add = page.getByRole("dialog", { name: t("admin.teams.addMemberTitle") });
  await expect(add.getByLabel(t("admin.teams.member"), { exact: true })).toBeVisible();
  await closeDialog(page, add);

  // Into the dashboards without a reload, so the cache stays as the pickers left it.
  const nav = page.getByRole("navigation", { name: t("nav.label") });
  await nav.getByRole("link", { name: t("dashboards.nav"), exact: true }).click();
  const tree = page.getByRole("navigation", { name: t("dashboards.folders.label") });
  await tree.getByRole("treeitem", { name: new RegExp(world.parent.name) }).click();
  await tree.getByRole("treeitem", { name: new RegExp(world.child.name) }).click();
  const dialog = await openFolderAccess(page, world.child);
  await pickEverySubject(dialog);
  await closeDialog(page, dialog);
});

test("an admin and custom roles with folders:permissions open the folder access dialog", async ({
  pageAs,
}) => {
  const world = await orgWithFolders();
  for (const member of [world.admin, world.folderManager, world.accessManager]) {
    const page = await pageAs(member.email, member.password);
    await page.goto(`/dashboards?folder=${world.parent.id}`);
    if (member === world.accessManager) {
      // Without folders:write the folder shows "Access…" and no action that changes it.
      await expect(page.getByRole("button", { name: t("dashboards.access") })).toBeVisible();
      for (const write of ["dashboards.folders.edit", "dashboards.folders.delete"] as const) {
        await expect(page.getByRole("button", { name: t(write) })).toHaveCount(0);
      }
    }
    const dialog = await openFolderAccess(page, world.parent);
    await expect(dialog.getByRole("list", { name: t("admin.access.listLabel") })).toContainText(
      world.grantedTeam,
    );
    if (member === world.admin) {
      await pickEverySubject(dialog);
    } else {
      // The custom roles may read no users, teams or roles, so there is no one to pick.
      await expect(dialog.getByText(t("admin.access.cannotPick"))).toBeVisible();
    }
    await closeDialog(page, dialog);
  }
});
