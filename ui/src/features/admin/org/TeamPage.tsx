import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { orgAppearanceQuery } from "../../../appearance/api";
import { BackLink } from "../../../components/BackLink";
import { Badge, BadgeItem, BadgeList } from "../../../components/Badge";
import { Button, buttonClass } from "../../../components/Button";
import { Card, CardBody, CardGrid } from "../../../components/Card";
import { Checkbox } from "../../../components/Checkbox";
import { ConfirmDialog, Dialog } from "../../../components/Dialog";
import { Field, Input } from "../../../components/Field";
import { Hint } from "../../../components/Hint";
import { List, Row } from "../../../components/List";
import { Notice as KitNotice } from "../../../components/Notice";
import { Select } from "../../../components/Select";
import { type Translate, useI18n } from "../../../i18n/i18n";
import { awaitsFirstAnswer } from "../../../lib/firstAnswer";
import { queued, useWaitingChanges } from "../../../lib/queuedChanges";
import { SEARCH_DELAY_MS } from "../../../lib/searchDelay";
import { useSettled } from "../../../lib/useSettled";
import { useWaitAtMost } from "../../../lib/useWaitAtMost";
import { PersonAvatar } from "../../../people/PersonAvatar";
import { errorReason, reasonText } from "../../datasources/reasons";
import {
  adminKeys,
  fetchTeam,
  listTeamCandidates,
  listTeamMembers,
  MAX_PAGE_SIZE,
  MAX_TEAM_ROLES,
  putTeamMember,
  removeTeamMember,
  setTeamRoles,
  TEAM_CANDIDATES,
  TEAM_ROLES,
  type Team,
  type TeamMember,
  type TeamRole,
} from "../api";
import { isBuiltInRole, roleLabel } from "../catalog";
import { formatDateTime } from "../components/format";
import { storedItem, usePagedList } from "../components/lists";
import { Notice, useNotice } from "../components/Notice";
import { useRowKeys } from "../components/rows";
import { LoadState, Section } from "../components/Section";
import { errorText } from "../errors";
import { TEAM_ERRORS } from "../errorTexts";
import { type AdminTo, allowedWhen, useAdminAccess } from "../sections";
import { groupsText, holdsRole, useRoles } from "./shared";
import { TeamGroupsCard, teamGroupsQuery } from "./TeamGroups";
import { TeamSettingsCard } from "./TeamSettings";
import "../admin.css";

const TEAM_ROLE_TEXT = {
  member: "admin.teams.teamRole.member",
  maintainer: "admin.teams.teamRole.maintainer",
} as const;

const teamRoute = getRouteApi("/_app/admin/org/teams/$teamId");

/** The team page as a route; keyed, so moving between teams starts with fresh state. */
export function TeamRoutePage() {
  const { teamId } = teamRoute.useParams();
  return <TeamPage key={teamId} teamId={teamId} listPath="/admin/org/teams" />;
}

/** A role given (`on`) or taken, or an undo: the roles before, if they are still `expected`. */
type RolesChange =
  | { role: string; on: boolean }
  | { restore: readonly string[]; expected: readonly string[] };

function rolesAfter(roles: readonly string[], change: RolesChange): string[] {
  if ("restore" in change) {
    return [...change.restore];
  }
  const rest = roles.filter((role) => role !== change.role);
  return change.on ? [...rest, change.role] : rest;
}

function sameRoles(a: readonly string[], b: readonly string[]): boolean {
  return [...a].sort().join("\n") === [...b].sort().join("\n");
}

/**
 * One team: its members with their team role, and the roles the team gives its members. In the
 * administration and, for everyone else, as a read page (`listPath` "/teams"), where the team's
 * Team-Admins manage it: rename, roles they hold, members (board Access084, D9).
 */
export function TeamPage({ teamId, listPath }: { teamId: string; listPath: AdminTo }) {
  const { dateLocale, t, timeZone } = useI18n();
  const when = (ms: number) => formatDateTime(ms, dateLocale, timeZone);
  const access = useAdminAccess();
  const orgId = access.orgId ?? "";
  const queryClient = useQueryClient();
  const canRead = access.has("teams:read");
  const canWrite = access.has("teams:write");
  const team = useQuery({
    queryKey: adminKeys.team(orgId, teamId),
    queryFn: () => fetchTeam(orgId, teamId),
    enabled: canRead && orgId !== "",
  });
  // The member list needs users:read or a place in the team (docs/api/access.md, Teams).
  const callerRole = team.data?.callerRole ?? null;
  const seesMembers = access.has("users:read") || callerRole !== null;
  const members = usePagedList(
    [...adminKeys.team(orgId, teamId), "members"],
    (cursor) => listTeamMembers(orgId, teamId, { cursor }),
    canRead && orgId !== "" && team.data !== undefined && seesMembers,
  );
  const roles = useRoles(access.orgId, access.has("roles:read"));
  // The cards stand above each other and are drawn once, whole: one that grows as its own answer
  // arrives pushes down what a person already reads below it. A part that fails holds nothing back,
  // a slow one only for a moment.
  const groups = useQuery({
    ...teamGroupsQuery(orgId, teamId),
    enabled: team.data !== undefined,
  });
  const waiting = useWaitAtMost(
    team.data !== undefined && [members.query, roles, groups].some(awaitsFirstAnswer),
  );
  const notice = useNotice();
  const [adding, setAdding] = useState(false);
  const [changingRoles, setChangingRoles] = useState(false);
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  // "Mitglied suchen", by name or address (board frame 11): a filter over the loaded members, and
  // while more are on the server, its search over the whole team.
  const [search, setSearch] = useState("");
  const loaded = members.items ?? [];
  const needle = search.trim().toLowerCase();
  const asked = useSettled(needle, SEARCH_DELAY_MS);
  const searches = needle !== "" && members.hasMore;
  const found = useQuery({
    queryKey: [...adminKeys.team(orgId, teamId), "members", "search", asked],
    queryFn: ({ signal }) =>
      listTeamMembers(orgId, teamId, { q: asked, limit: MAX_PAGE_SIZE }, signal),
    enabled: searches && asked !== "",
    placeholderData: keepPreviousData,
  });
  const here = loaded.filter(
    (member) =>
      member.name.toLowerCase().includes(needle) || member.email.toLowerCase().includes(needle),
  );
  // Until the server answered for what is typed now, those who are loaded already.
  const answered = asked === needle && !found.isPlaceholderData ? found.data?.items : undefined;
  const rows = needle === "" ? loaded : searches ? (answered ?? here) : here;
  const looking = searches && answered === undefined && found.error === null;
  const keys = useRowKeys(rows.length);
  const assigned = team.data?.roles ?? [];

  // Who joins or leaves the team gains or loses its roles, so changing members needs holding
  // them, plus teams:members or being a maintainer of this team (docs/api/access.md, Teams).
  // The server says the caller's own role, also before (or without) the member list (RG-25).
  const isMaintainer = callerRole === "maintainer";
  // Team-Admins rename their team in its settings and set the roles they hold themselves
  // (RG-24, RG-42, D9).
  const canRename = canWrite || isMaintainer;
  const canSetRoles = canWrite || isMaintainer;
  const holdsTeamRoles = assigned.every((role) => holdsRole(access, role, roles.data));
  const canManageMembers =
    (access.has("teams:members") || isMaintainer) && holdsTeamRoles && team.data !== undefined;

  // A team's settings and memberships change what the organization's look gives its members
  // (their team's time zone and start dashboard, RG-42), so that is read again too.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: adminKeys.teams(orgId) }),
      queryClient.invalidateQueries({ queryKey: orgAppearanceQuery(orgId).queryKey }),
    ]);

  // A team role chosen while another is being saved is saved after it, and shows at once.
  const waitingTeamRoles = useWaitingChanges<{ member: TeamMember; role: TeamRole }>(
    "team",
    orgId,
    teamId,
    "memberRoles",
  );
  // Team memberships carry no version: undo puts back the team role as it was when changed here.
  const changeTeamRole = useMutation({
    ...queued("team", orgId, teamId, "memberRoles"),
    mutationFn: async (input: { member: TeamMember; role: TeamRole; undo: boolean }) => {
      const { userId } = input.member;
      const before = storedItem<TeamMember>(
        queryClient,
        [...adminKeys.team(orgId, teamId), "members"],
        (member) => member.userId === userId,
      );
      return {
        changed: await putTeamMember(orgId, teamId, userId, input.role),
        previous: (before ?? input.member).role,
      };
    },
    onSuccess: async ({ changed, previous }, { member, undo }) => {
      await refresh();
      const message = t("admin.teams.teamRoleChanged", {
        name: member.name,
        role: t(TEAM_ROLE_TEXT[changed.role]),
      });
      notice.show(
        undo
          ? { message }
          : {
              message,
              undo: () => changeTeamRole.mutate({ member: changed, role: previous, undo: true }),
            },
      );
    },
    onError: (error) => notice.showError(errorText(t, error, TEAM_ERRORS)),
  });

  const remove = useMutation({
    mutationFn: (member: TeamMember) => removeTeamMember(orgId, teamId, member.userId),
    onSuccess: async (_, member) => {
      setRemoving(null);
      await refresh();
      notice.show({ message: t("admin.teams.memberRemoved", { name: member.name }) });
    },
  });

  // Boxes ticked one after the other add up: each is a change of its own, made on what is stored
  // when its turn comes, and shown at once.
  const waitingRoles = useWaitingChanges<RolesChange>("team", orgId, teamId, "roles");
  const assignedNext = waitingRoles.reduce<readonly string[]>(rolesAfter, assigned);
  const changeRoles = useMutation({
    ...queued("team", orgId, teamId, "roles"),
    mutationFn: async (input: RolesChange) => {
      let stored = queryClient.getQueryData<Team>(adminKeys.team(orgId, teamId))?.roles ?? assigned;
      if ("restore" in input) {
        // Roles carry no version: undo first checks that nobody changed them since.
        stored = (await fetchTeam(orgId, teamId)).roles;
        if (!sameRoles(stored, input.expected)) {
          throw new ChangedMeanwhile();
        }
      }
      return {
        changed: await setTeamRoles(orgId, teamId, rolesAfter(stored, input)),
        previous: stored,
      };
    },
    onSuccess: async ({ changed, previous }, input) => {
      await refresh();
      const undone = "restore" in input;
      const message = t(undone ? "admin.teams.rolesRestored" : "admin.teams.rolesChanged");
      notice.show(
        undone
          ? { message }
          : {
              message,
              undo: () => changeRoles.mutate({ restore: previous, expected: changed.roles }),
            },
      );
    },
    onError: async (error) => {
      if (error instanceof ChangedMeanwhile) {
        await refresh();
        notice.showError(t("admin.common.changedMeanwhile"));
        return;
      }
      notice.showError(errorText(t, error, TEAM_ERRORS));
    },
  });

  const back = <BackLink link={{ to: listPath }}>{t("admin.teams.back")}</BackLink>;

  const offeredRoles = (roles.data ?? []).filter((role) => role.id !== "owner");
  const full = assignedNext.length >= MAX_TEAM_ROLES;

  // The header's line (board frame 11): members, Team-Admins, and the space when it is offered.
  const meta =
    team.data === undefined
      ? undefined
      : [
          t(
            team.data.memberCount === 1
              ? "admin.teams.meta.membersOne"
              : "admin.teams.meta.members",
            {
              count: team.data.memberCount,
            },
          ),
          t(
            (team.data.admins ?? []).length === 1
              ? "admin.teams.meta.adminsOne"
              : "admin.teams.meta.admins",
            { count: (team.data.admins ?? []).length },
          ),
          ...(team.data.spaceFolderId == null
            ? []
            : [
                t(
                  team.data.spaceDashboards === 1
                    ? "admin.teams.meta.spaceOne"
                    : "admin.teams.meta.space",
                  { count: team.data.spaceDashboards ?? 0 },
                ),
              ]),
        ].join(" · ");
  const offersSpace = team.data?.spaceFolderId != null;
  // A Team-Admin without teams:write gives and takes only roles they hold (board frame 11).
  const heldRoles = offeredRoles.filter((role) => holdsRole(access, role.id, roles.data));
  const givenByAdmin = assigned.filter((role) => !holdsRole(access, role, roles.data));

  return (
    <Section
      title="admin.teams.title"
      heading={team.data?.name}
      back={back}
      leadText={meta}
      allowed={allowedWhen(access, canRead)}
      actions={
        team.data === undefined || !offersSpace ? undefined : (
          <>
            {/* Board Access084, frame 11: the team's space, when the server says it may be opened. */}
            {team.data.spaceFolderId == null ? null : (
              <Link
                to="/dashboards"
                search={{ folder: team.data.spaceFolderId }}
                className={buttonClass()}
              >
                {t("admin.teams.openSpace")}
              </Link>
            )}
          </>
        )
      }
    >
      {changingRoles ? null : <Notice notice={notice.notice} onDismiss={notice.clear} />}
      {team.data === undefined || waiting ? (
        <LoadState error={team.error} onRetry={() => void team.refetch()} />
      ) : (
        <>
          <Card
            title={t("admin.teams.members")}
            // One header row (board frame 11): the title, a compact search, then "Hinzufügen…".
            headerSearch={
              seesMembers && loaded.length > 0 ? (
                <Input
                  type="search"
                  aria-label={t("admin.teams.searchMember")}
                  placeholder={t("admin.teams.searchMember")}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              ) : null
            }
            headerEnd={
              canManageMembers ? (
                <Button
                  size="small"
                  aria-label={t("admin.teams.addMemberNamed")}
                  onClick={() => setAdding(true)}
                >
                  {t("admin.teams.addMember")}
                </Button>
              ) : null
            }
          >
            {!holdsTeamRoles && (access.has("teams:members") || isMaintainer) ? (
              <CardBody>
                <p className="admin-section__lead">{t("admin.teams.rolesAboveYou")}</p>
              </CardBody>
            ) : null}
            {!seesMembers ? (
              <CardBody>
                <p className="admin-empty">{t("admin.read.namesHint")}</p>
              </CardBody>
            ) : members.items === undefined ? (
              <CardBody>
                <LoadState
                  error={members.query.error}
                  onRetry={() => void members.query.refetch()}
                />
              </CardBody>
            ) : loaded.length === 0 ? (
              <CardBody>
                <p className="admin-empty">{t("admin.teams.noMembers")}</p>
              </CardBody>
            ) : rows.length === 0 ? (
              <CardBody>
                {looking ? (
                  <LoadState error={null} onRetry={() => undefined} />
                ) : searches && found.error !== null ? (
                  <LoadState error={found.error} onRetry={() => void found.refetch()} />
                ) : (
                  <p className="admin-empty">{t("admin.teams.noMatch")}</p>
                )}
              </CardBody>
            ) : (
              <List label={t("admin.teams.members")} flush {...keys.listProps}>
                {rows.map((member, index) => (
                  <Row
                    key={member.userId}
                    {...keys.rowProps(index)}
                    leading={<PersonAvatar id={member.userId} name={member.name} />}
                    title={member.name}
                    // Without users:read the server sends names only (board Access084, frame 10).
                    meta={
                      access.has("users:read") && member.email !== "" ? member.email : undefined
                    }
                    // "Herkunft" (frame 11): by hand with who and when, through a group, or both.
                    detail={originText(t, member, when)}
                    actions={
                      canManageMembers ? (
                        <>
                          <Select
                            aria-label={t("admin.teams.teamRoleOf", { name: member.name })}
                            value={
                              waitingTeamRoles.findLast((c) => c.member.userId === member.userId)
                                ?.role ?? member.role
                            }
                            onChange={(next) => {
                              const role = TEAM_ROLES.find((candidate) => candidate === next);
                              if (role !== undefined) {
                                changeTeamRole.mutate({ member, role, undo: false });
                              }
                            }}
                          >
                            {TEAM_ROLES.map((role) => (
                              <option key={role} value={role}>
                                {t(TEAM_ROLE_TEXT[role])}
                              </option>
                            ))}
                          </Select>
                          <Button
                            aria-label={t("admin.teams.removeMemberNamed", { name: member.name })}
                            onClick={() => {
                              remove.reset();
                              setRemoving(member);
                            }}
                          >
                            {t("admin.common.removeAsk")}
                          </Button>
                        </>
                      ) : (
                        <Badge>{t(TEAM_ROLE_TEXT[member.role])}</Badge>
                      )
                    }
                  />
                ))}
              </List>
            )}
            {seesMembers && members.items !== undefined && loaded.length > 0 ? (
              <CardBody>
                <Hint>
                  {t(team.data.memberCount === 1 ? "admin.teams.shownOne" : "admin.teams.shown", {
                    count: team.data.memberCount,
                    shown: rows.length,
                  })}
                  {team.data.groupMembers === undefined
                    ? null
                    : ` · ${t("admin.teams.origins", {
                        group: team.data.groupMembers,
                        hand: team.data.memberCount - team.data.groupMembers,
                      })}`}
                </Hint>
              </CardBody>
            ) : null}
            {members.hasMore && needle === "" ? (
              <CardBody>
                <Button onClick={members.loadMore}>{t("admin.common.showMore")}</Button>
              </CardBody>
            ) : null}
          </Card>

          <CardGrid>
            <Card
              title={t("admin.teams.roles")}
              headerEnd={
                canSetRoles && roles.data !== undefined ? (
                  <Button
                    size="small"
                    aria-label={t("admin.teams.changeRolesNamed")}
                    onClick={() => setChangingRoles(true)}
                  >
                    {t("admin.teams.changeRoles")}
                  </Button>
                ) : null
              }
            >
              <CardBody>
                {assigned.length === 0 ? (
                  <p className="admin-empty">{t("admin.teams.noRoles")}</p>
                ) : (
                  <BadgeList label={t("admin.teams.roles")}>
                    {assigned.map((role) => (
                      <BadgeItem key={role}>
                        {roleLabel(t, role, roles.data)}
                        {isBuiltInRole(role) ? null : t("admin.teams.customRoleSuffix")}
                      </BadgeItem>
                    ))}
                  </BadgeList>
                )}
                <p className="admin-section__lead">
                  {t("admin.teams.rolesLead", { count: MAX_TEAM_ROLES })}
                </p>
                {isMaintainer && !canWrite ? (
                  <p className="admin-section__lead">
                    {t("admin.teams.rolesYouHold", {
                      roles:
                        heldRoles.length === 0
                          ? t("admin.teams.rolesYouHoldNone")
                          : heldRoles.map((role) => roleLabel(t, role.id, roles.data)).join(", "),
                    })}
                    {givenByAdmin.length === 0
                      ? null
                      : ` ${t(
                          givenByAdmin.length === 1
                            ? "admin.teams.rolesGivenByAdminOne"
                            : "admin.teams.rolesGivenByAdmin",
                          {
                            roles: givenByAdmin
                              .map((role) =>
                                t("admin.teams.quotedRole", {
                                  role: roleLabel(t, role, roles.data),
                                }),
                              )
                              .join(", "),
                          },
                        )}`}
                  </p>
                ) : null}
              </CardBody>
            </Card>
            <TeamGroupsCard
              orgId={orgId}
              teamId={teamId}
              teamName={team.data.name}
              canWrite={canWrite}
              notice={notice}
            />
          </CardGrid>
          {canRename ? (
            <TeamSettingsCard orgId={orgId} team={team.data} notice={notice} onChanged={refresh} />
          ) : null}
        </>
      )}
      {changingRoles && roles.data !== undefined ? (
        <Dialog
          open
          title={t("admin.teams.changeRolesTitle", { name: team.data?.name ?? "" })}
          onClose={() => setChangingRoles(false)}
        >
          <Notice notice={notice.notice} onDismiss={notice.clear} />
          <fieldset className="admin-fieldset">
            <legend>{t("admin.teams.roles")}</legend>
            <div className="admin-checks">
              {offeredRoles.map((role) => {
                const checked = assignedNext.includes(role.id);
                // Giving and taking a team role both need holding its permissions. A role
                // that stays changes nothing, so a stronger role an admin gave does not block
                // the others (docs/api/access.md, Teams; board Access084, D13).
                const held = holdsRole(access, role.id, roles.data);
                const blocked = !held || (!checked && full);
                return (
                  <Checkbox
                    key={role.id}
                    checked={checked}
                    disabled={blocked}
                    onChange={() => changeRoles.mutate({ role: role.id, on: !checked })}
                    label={roleLabel(t, role.id, roles.data)}
                  />
                );
              })}
            </div>
          </fieldset>
        </Dialog>
      ) : null}
      {adding ? (
        <AddTeamMemberDialog
          orgId={orgId}
          teamId={teamId}
          onClose={() => setAdding(false)}
          onAdded={async (name) => {
            setAdding(false);
            await refresh();
            notice.show({ message: t("admin.teams.memberAdded", { name }) });
          }}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        title={t("admin.teams.removeMemberTitle")}
        confirmLabel={t("admin.common.remove")}
        busy={remove.isPending}
        error={remove.error === null ? null : removeErrorText(t, remove.error)}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing !== null) {
            remove.mutate(removing);
          }
        }}
      >
        {t("admin.teams.removeMemberText", {
          name: removing?.name ?? "",
          team: team.data?.name ?? "",
        })}
      </ConfirmDialog>
    </Section>
  );
}

/** Why a removal from the team failed: an "IdP entscheidet" group keeps the person in it. */
function removeErrorText(t: Translate, error: unknown): string {
  const reason = errorReason(error);
  const said = reason === undefined ? undefined : reasonText(t, reason);
  return said ?? errorText(t, error, TEAM_ERRORS);
}

/**
 * Where a member comes from ("Herkunft", board Access084, frame 11): by hand, with who added them
 * and when; through a group; or by hand with a group leading them in as well. Nothing for those
 * the server does not tell.
 */
function originText(
  t: Translate,
  member: TeamMember,
  when: (ms: number) => string,
): string | undefined {
  const groups = member.groups ?? [];
  if (member.byHand === undefined) {
    return groups.length === 0 ? undefined : groupsText(t, groups);
  }
  if (!member.byHand) {
    return groups.length === 0 ? t("admin.teams.origin.group") : groupsText(t, groups);
  }
  if (groups.length > 0) {
    return t("admin.teams.origin.handAndGroup", {
      groups: groups
        .map((origin) => t("admin.teams.origin.groupName", { group: origin.group }))
        .join(", "),
    });
  }
  const date = when(member.addedAt);
  return member.addedByName === undefined
    ? t("admin.teams.origin.hand", { date })
    : t("admin.teams.origin.handBy", { name: member.addedByName, date });
}

/** Undo found the value changed by someone else since the change it would revert. */
class ChangedMeanwhile extends Error {}

function AddTeamMemberDialog({
  orgId,
  teamId,
  onClose,
  onAdded,
}: {
  orgId: string;
  teamId: string;
  onClose: () => void;
  onAdded: (name: string) => void;
}) {
  const { t } = useI18n();
  // Who may join is asked from the server, which knows the whole team (RG-24).
  const [search, setSearch] = useState("");
  const asked = useSettled(search.trim(), SEARCH_DELAY_MS);
  const candidates = useQuery({
    queryKey: [...adminKeys.team(orgId, teamId), "candidates", asked],
    queryFn: ({ signal }) => listTeamCandidates(orgId, teamId, asked, signal),
    placeholderData: keepPreviousData,
  });
  const options = candidates.data?.map((candidate) => ({
    id: candidate.userId,
    label:
      candidate.email === undefined
        ? candidate.name
        : t("admin.common.nameAndEmail", { name: candidate.name, email: candidate.email }),
  }));
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<TeamRole>("member");
  const shown = options?.find((option) => option.id === userId) ?? options?.[0];
  // The answer to an older search may still stand there: from it only who was picked, or fits what
  // is typed now.
  const typed = search.trim();
  const answered = asked === typed && !candidates.isPlaceholderData;
  const fits =
    answered ||
    shown?.id === userId ||
    shown?.label.toLowerCase().includes(typed.toLowerCase()) === true;
  const chosen = fits ? shown : undefined;
  const add = useMutation({
    mutationFn: (id: string) => putTeamMember(orgId, teamId, id, role),
    onSuccess: (added) => onAdded(added.name),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosen !== undefined && !add.isPending) {
      add.mutate(chosen.id);
    }
  }

  // Everyone is in the team already; with a search, only when nothing was typed.
  const empty = options?.length === 0 && asked === "" && !candidates.isPlaceholderData;
  return (
    <Dialog
      open
      title={t("admin.teams.addMemberTitle")}
      onClose={onClose}
      onSubmit={submit}
      footer={
        options === undefined || empty ? undefined : (
          <Button
            variant="primary"
            type="submit"
            aria-disabled={add.isPending || chosen === undefined}
          >
            {t("admin.teams.addMemberSubmit")}
          </Button>
        )
      }
    >
      {empty ? (
        <p>{t("admin.teams.everyoneIn")}</p>
      ) : (
        <>
          <Field label={t("admin.teams.searchCandidate")}>
            <Input
              type="search"
              value={search}
              autoComplete="off"
              data-autofocus
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
          <Field
            label={t("admin.teams.member")}
            hint={
              (options?.length ?? 0) >= TEAM_CANDIDATES
                ? t("admin.teams.firstCandidates", { count: TEAM_CANDIDATES })
                : undefined
            }
          >
            {options === undefined ? (
              <LoadState error={candidates.error} onRetry={() => void candidates.refetch()} />
            ) : options.length === 0 ? (
              <p className="admin-empty">{t("admin.teams.noCandidate")}</p>
            ) : (
              <Select value={shown?.id ?? ""} onChange={setUserId}>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("admin.teams.teamRole")} hint={t("admin.teams.teamRoleHint")}>
            <Select
              value={role}
              onChange={(choice) => {
                const next = TEAM_ROLES.find((candidate) => candidate === choice);
                if (next !== undefined) {
                  setRole(next);
                }
              }}
            >
              {TEAM_ROLES.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {t(TEAM_ROLE_TEXT[candidate])}
                </option>
              ))}
            </Select>
          </Field>
          {add.error === null ? null : (
            <KitNotice tone="danger" role="alert">
              {errorText(t, add.error, TEAM_ERRORS)}
            </KitNotice>
          )}
        </>
      )}
    </Dialog>
  );
}
