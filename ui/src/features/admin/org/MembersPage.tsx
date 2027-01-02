import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { meQuery } from "../../../api/auth";
import { isApiError } from "../../../api/client";
import { orgQuery } from "../../../api/orgs";
import { listPendingRegistrations, registrationsKey } from "../../../auth/registrationApi";
import { trimWhitespace } from "../../../auth/validation";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { ContextMenu, useRowContextMenu } from "../../../components/ContextMenu";
import { CutText } from "../../../components/CutText";
import { ConfirmDialog, FormDialog } from "../../../components/Dialog";
import { Field } from "../../../components/Field";
import { Icon } from "../../../components/Icon";
import { LazyPiece, pieceSource } from "../../../components/LazyPiece";
import { shareColumns } from "../../../components/ListArea";
import { LabelledSelect, ListToolbar } from "../../../components/ListToolbar";
import { STACK_ROLES } from "../../../components/stackTable";
import { TableScroll } from "../../../components/Table";
import { TabPanel, Tabs } from "../../../components/Tabs";
import { TextField } from "../../../components/TextField";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../../components/ToolbarMenu";
import { type MessageKey, type Translate, useI18n } from "../../../i18n/i18n";
import { queued, useWaitingChanges } from "../../../lib/queuedChanges";
import { useTogether } from "../../../org/useTogether";
import { PersonAvatar } from "../../../people/PersonAvatar";
import { RemovePictureDialog } from "../../../people/RemovePictureDialog";
import { useWithPicture } from "../../../people/withPicture";
import { relativeTime } from "../../../shell/startData";
import { errorReason, reasonText } from "../../datasources/reasons";
import { resetMemberSecondFactor } from "../../security/api";
import { ResetSecondFactorDialog, SecondFactorBadge } from "../../security/ResetDialog";
import {
  addMember,
  adminKeys,
  changeMemberRole,
  listMembers,
  listRemovedMembers,
  type Member,
  type RemovedMember,
  readmitMember,
  removeMember,
} from "../api";
import { roleLabel } from "../catalog";
import { formatDateTime } from "../components/format";
import { JUST_ASKED_MS, storedItem, usePagedList } from "../components/lists";
import { Notice, useNotice } from "../components/Notice";
import { useRowKeys } from "../components/rows";
import { LoadState, Section } from "../components/Section";
import { errorText } from "../errors";
import { ADD_MEMBER_ERRORS, MEMBER_ERRORS } from "../errorTexts";
import {
  type IssuedInvitation,
  invitationKeys,
  listInvitations,
  sendPasswordLink,
} from "../invitationsApi";
import { allowedWhen, useAdminAccess, useEmbeddedSection } from "../sections";
import { InviteDialog, LinksDialog, PendingInvitations } from "./Invitations";
import { groupsText, holdsRole, RoleSelect, useRoles } from "./shared";
import "../admin.css";
import "./members.css";

// The requests from self-registration, with their texts: only where registration is used.
const REQUESTS = pieceSource<{ orgId: string }>(() =>
  import("./Registrations").then((module) => ({ default: module.PendingRegistrations })),
);

/**
 * Why a change of a member failed: the last owner, an "IdP decides" group mapping that holds the
 * role, or what the caller does not hold, each by the server's reason (`MEMBER_ERRORS`).
 */
function memberErrorText(t: Translate, error: unknown): string {
  return errorText(t, error, MEMBER_ERRORS);
}

const appRoute = getRouteApi("/_app");

/** The page's lists; the address names the one shown (`#requests`, as the mail about one links). */
type PeopleList = "members" | "invitations" | "requests";

const LIST_LABEL: Record<PeopleList, MessageKey> = {
  members: "admin.members.showMembers",
  invitations: "admin.members.showInvitations",
  requests: "admin.members.showRequests",
};

/** How many a paged list holds: with a plus while there is more to load. */
function countText(count: number, more: boolean): string {
  return more ? `${count}+` : String(count);
}

/** How a member joined, in words; empty when the server does not say. */
function joinedText(t: Translate, joinedBy: string | null | undefined): string {
  switch (joinedBy) {
    case "invitation":
      return t("admin.members.originInvitation");
    case "creator":
      return t("admin.members.originCreator");
    case "scim_owned":
      return t("admin.members.originScim");
    case "direct":
      return t("admin.members.originDirect");
    case "server_admin":
      return t("admin.members.originServerAdmin");
    default:
      return "";
  }
}

/**
 * Where a membership comes from (board Access084, frame 13): how the member joined and the groups
 * that lead them in, side by side. Only for those who manage members, who get these fields.
 */
export function originText(t: Translate, member: Member): string {
  const groups = member.groups ?? [];
  const joined = joinedText(t, member.joinedBy);
  if (groups.length === 0) {
    return joined;
  }
  const viaGroups = groupsText(t, groups);
  return joined === "" ? viaGroups : t("admin.members.originAlso", { joined, groups: viaGroups });
}

/** What a member is besides their role, together on one line: beside the name or under it. */
function MemberBadges({ member, you }: { member: Member; you: boolean }) {
  const { t } = useI18n();
  if (!you && member.serverAdmin !== true && member.technical !== true) {
    return null;
  }
  return (
    <span className="admin-person__badges">
      {you ? <Badge>{t("admin.members.you")}</Badge> : null}
      {member.serverAdmin === true ? (
        <Badge title={t("admin.members.serverAdminHint")}>{t("admin.members.serverAdmin")}</Badge>
      ) : null}
      {member.technical === true ? <Badge>{t("admin.members.technical")}</Badge> : null}
    </span>
  );
}

export function MembersPage() {
  const { dateLocale, t, language, timeZone } = useI18n();
  const { me } = appRoute.useRouteContext();
  const access = useAdminAccess();
  const orgId = access.orgId ?? "";
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  const canRead = access.has("users:read");
  // Adding, changing and removing members all need users:write (docs/api/access.md, Members).
  const canWrite = access.has("users:write");
  // Invitations by mail or link (docs/api/mail.md, "Invitations").
  const canInvite = access.has("users:invite");
  const roles = useRoles(access.orgId, access.has("roles:read"));
  const list = usePagedList(
    adminKeys.members(orgId),
    (cursor) => listMembers(orgId, cursor),
    canRead,
  );
  // The other lists, asked for with the members: the tabs are drawn once, whole, with their counts.
  const requests = useQuery({
    queryKey: registrationsKey,
    queryFn: listPendingRegistrations,
    enabled: access.isServerAdmin,
    staleTime: JUST_ASKED_MS,
  });
  const invitations = usePagedList(
    invitationKeys.list(orgId),
    (cursor) => listInvitations(orgId, cursor),
    canInvite,
    false,
    JUST_ASKED_MS,
  );
  // Only for the first answer, a refusal included: the lists above read again when they mount
  // after a failed read, and waiting for that would take them away again, over and over.
  const waiting = [list.query, requests, invitations.query].some(
    (query) => query.isLoading && !query.isFetched && query.failureCount === 0,
  );
  const embedded = useEmbeddedSection();
  const location = useLocation();
  const listsId = useId();
  const asked = location.hash;
  // Requests are listed where there are any (self-registration is off on most servers), and as
  // long as one stays on them.
  const lists: PeopleList[] = [
    "members",
    ...(canInvite ? (["invitations"] as const) : []),
    ...(access.isServerAdmin && ((requests.data?.length ?? 0) > 0 || asked === "requests")
      ? (["requests"] as const)
      : []),
  ];
  const shown = lists.find((name) => name === asked) ?? "members";
  const showList = (next: PeopleList) =>
    void navigate({
      to: ".",
      // The organization's detail keeps its tab there.
      search: (previous) => previous,
      hash: next === "members" ? "" : next,
      // Kept: the way back to the phone's list of sections (SettingsLayout.tsx).
      state: true,
      replace: true,
      resetScroll: false,
    });
  const counts: Record<PeopleList, string> = {
    members: countText(list.items?.length ?? 0, list.hasMore),
    invitations: countText(invitations.items?.length ?? 0, invitations.hasMore),
    requests: String(requests.data?.length ?? 0),
  };
  const notice = useNotice();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);
  // Changing one's own role asks first: it may take this page away (RG-23).
  const [ownRole, setOwnRole] = useState<{ member: Member; role: string } | null>(null);
  // The invitation dialog, filled in when "Add member" hands a person with an account over.
  const [inviting, setInviting] = useState<{ email: string; role: string } | null>(null);
  const [links, setLinks] = useState<IssuedInvitation[] | null>(null);
  const [resetting, setResetting] = useState<Member | null>(null);
  // "Mit Entfernten": also those removed by hand while groups still lead them in.
  const [withRemoved, setWithRemoved] = useState(false);
  const removedList = useQuery({
    queryKey: [...adminKeys.members(orgId), "removed"],
    queryFn: () => listRemovedMembers(orgId),
    enabled: canWrite && withRemoved,
  });
  const removed = withRemoved ? (removedList.data ?? []) : [];
  const members = list.items ?? [];
  const keys = useRowKeys(members.length);
  const activeFormat = new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" });

  const refresh = () => queryClient.invalidateQueries({ queryKey: adminKeys.org(orgId) });

  /**
   * After a change to one's own membership: the shell's organizations and role are read again,
   * and the page is left when it is no longer open to the caller (RG-23).
   */
  const afterOwnChange = async (removed: boolean) => {
    await queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    await router.invalidate();
    const permissions = removed
      ? []
      : ((await queryClient.fetchQuery(orgQuery(orgId)).catch(() => undefined))?.permissions ?? []);
    if (!permissions.includes("users:read")) {
      await navigate({ to: "/" });
    }
  };

  // Members carry no version, so undo restores the previous role as it was when changed here; a
  // change someone else made in between is overwritten. The server still checks the guards.
  // A role chosen while another is being saved is saved after it, and shows at once.
  const waitingRoles = useWaitingChanges<{ member: Member; role: string }>(
    "members",
    orgId,
    "roles",
  );
  const changeRole = useMutation({
    ...queued("members", orgId, "roles"),
    mutationFn: async (input: { member: Member; role: string; undo: boolean }) => {
      const { userId } = input.member;
      const before = storedItem<Member>(
        queryClient,
        adminKeys.members(orgId),
        (member) => member.userId === userId,
      );
      return {
        changed: await changeMemberRole(orgId, userId, input.role),
        previous: (before ?? input.member).role,
      };
    },
    onSuccess: async ({ changed, previous }, { member, undo }) => {
      setOwnRole(null);
      await refresh();
      if (member.userId === me.id) {
        await afterOwnChange(false);
      }
      const name = roleLabel(t, changed.role, roles.data);
      notice.show(
        undo
          ? { message: t("admin.members.roleRestored", { name: member.name, role: name }) }
          : {
              message: t("admin.members.roleChanged", { name: member.name, role: name }),
              undo: () => changeRole.mutate({ member: changed, role: previous, undo: true }),
            },
      );
    },
    onError: (error) => {
      notice.showError(memberErrorText(t, error));
      // The member list may be older than the mapping that locked the role.
      void refresh();
    },
  });

  const passwordLink = useMutation({
    mutationFn: (member: Member) => sendPasswordLink(orgId, member.userId),
    onSuccess: (_, member) =>
      notice.show({ message: t("admin.members.passwordLinkSent", { email: member.email }) }),
    onError: (error) => notice.showError(passwordLinkErrorText(t, error)),
  });

  const readmit = useMutation({
    mutationFn: (person: RemovedMember) => readmitMember(orgId, person.userId),
    onSuccess: async (_, person) => {
      await refresh();
      notice.show({ message: t("admin.members.readmitted", { name: person.name }) });
    },
    onError: (error) => {
      // A locked account, or one that is a member again meanwhile.
      notice.showError(
        errorReason(error)?.reason === "members.account_locked"
          ? t("admin.members.readmitLocked")
          : errorText(t, error, ADD_MEMBER_ERRORS),
      );
    },
  });

  const remove = useMutation({
    mutationFn: (member: Member) => removeMember(orgId, member.userId),
    onSuccess: async (_, member) => {
      setRemoving(null);
      if (member.userId === me.id) {
        await afterOwnChange(true);
        return;
      }
      await refresh();
      notice.show({ message: t("admin.members.removed", { name: member.name }) });
    },
  });

  // Who shows a picture, and whose is about to be taken away.
  const pictured = useWithPicture(
    members.map((member) => member.userId),
    useTogether().pictures && canWrite,
  );
  const [pictureOf, setPictureOf] = useState<{ id: string; name: string } | null>(null);

  // Nobody changes or removes someone whose role holds more than they do, nor a role an "IdP
  // decides" group mapping sets. The server says per row what its guards allow (RG-18); an older
  // answer without it falls back to the role alone.
  function rightsOf(member: Member) {
    const canChange =
      member.canChange ??
      (canWrite && member.idpManaged !== true && holdsRole(access, member.role, roles.data));
    const canRemove = member.canRemove ?? canChange;
    const canReset =
      canChange &&
      member.userId !== me.id &&
      ((member.secondFactor?.methods.length ?? 0) > 0 || member.secondFactor?.lockedUntil != null);
    return { canChange, canRemove, canReset };
  }

  /** A member's "…", and the same on a right click in its row (board ContextMenus086, frame 6). */
  function memberEntries(member: Member): ToolbarMenuEntry[] {
    const { canChange, canRemove, canReset } = rightsOf(member);
    return [
      ...(canChange
        ? [
            {
              key: "password-link",
              label: t("admin.members.passwordLink"),
              disabled: passwordLink.isPending,
              onSelect: () => passwordLink.mutate(member),
            },
          ]
        : []),
      ...(canReset
        ? [
            {
              key: "reset",
              label: t("security.admin.reset"),
              icon: "shieldCheck" as const,
              onSelect: () => setResetting(member),
            },
          ]
        : []),
      ...(canWrite && member.userId !== me.id && pictured.has(member.userId)
        ? [
            {
              key: "picture",
              label: t("people.picture.removeOfAsk"),
              onSelect: () => setPictureOf({ id: member.userId, name: member.name }),
            },
          ]
        : []),
      ...(canRemove
        ? [
            ...(canChange ? [{ kind: "separator" as const, key: "sep" }] : []),
            {
              key: "remove",
              label: t("admin.common.removeAsk"),
              danger: true,
              onSelect: () => {
                remove.reset();
                setRemoving(member);
              },
            },
          ]
        : []),
    ];
  }
  const rowMenu = useRowContextMenu((id) => {
    const member = members.find((each) => each.userId === id);
    return member === undefined ? null : { title: member.name, entries: memberEntries(member) };
  });

  /** One list; a function, not a component, so it stays mounted while the page draws again. */
  function listOf(name: PeopleList) {
    if (name === "invitations") {
      return <PendingInvitations orgId={orgId} onLinks={setLinks} />;
    }
    if (name === "requests") {
      return <LazyPiece source={REQUESTS} props={{ orgId }} />;
    }
    return (
      <div className="admin-members-list">
        <div className="admin-table-card admin-members-card">
          <TableScroll title={t("admin.members.cardTitle")}>
            <ContextMenu {...rowMenu.props} />
            <table
              ref={shareColumns}
              data-columns=""
              className="admin-table admin-members"
              aria-label={t("admin.members.cardTitle")}
              {...STACK_ROLES.table}
              {...rowMenu.trigger}
            >
              <thead {...STACK_ROLES.rowgroup}>
                <tr {...STACK_ROLES.row}>
                  <th data-share="name" scope="col" {...STACK_ROLES.columnheader}>
                    {t("admin.members.colPerson")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("admin.members.colRole")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("admin.members.colTeam")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader} className="admin-members__sign-in">
                    {t("admin.members.colSignIn")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader} className="admin-members__fold">
                    {t("admin.members.colSecondFactor")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("admin.members.colActive")}
                  </th>
                  <th data-share="fit" scope="col" {...STACK_ROLES.columnheader}>
                    <span className="visually-hidden">{t("admin.members.colActions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody {...STACK_ROLES.rowgroup} {...keys.listProps}>
                {members.map((member, index) => {
                  const managed = member.idpManaged === true;
                  const { canChange } = rightsOf(member);
                  return (
                    <tr
                      key={member.userId}
                      className="admin-table__row"
                      {...STACK_ROLES.row}
                      {...keys.rowProps(index)}
                      {...rowMenu.row(member.userId)}
                    >
                      <td {...STACK_ROLES.cell}>
                        <div className="admin-person">
                          <PersonAvatar id={member.userId} name={member.name} />
                          <div className="admin-person__text">
                            <span className="admin-person__name">
                              {member.name}
                              <MemberBadges member={member} you={member.userId === me.id} />
                            </span>
                            <CutText className="admin-table__mono truncate" text={member.email} />
                          </div>
                        </div>
                      </td>
                      <td {...STACK_ROLES.cell}>
                        <div className="admin-members__role">
                          {canChange ? (
                            <RoleSelect
                              label={t("admin.members.roleOf", { name: member.name })}
                              value={
                                waitingRoles.findLast((c) => c.member.userId === member.userId)
                                  ?.role ?? member.role
                              }
                              roles={roles.data}
                              access={access}
                              onChange={(role) => {
                                if (member.userId === me.id) {
                                  // The question opens without the error of an earlier change.
                                  changeRole.reset();
                                  setOwnRole({ member, role });
                                } else {
                                  changeRole.mutate({ member, role, undo: false });
                                }
                              }}
                            />
                          ) : (
                            <span
                              className="admin-person__role"
                              title={
                                managed
                                  ? t("admin.members.idpManagedHint")
                                  : canWrite
                                    ? t("admin.members.aboveYou")
                                    : undefined
                              }
                            >
                              {roleLabel(t, member.role, roles.data)}
                              {managed ? (
                                <Badge className="admin-row__lock">
                                  <Icon name="lock" />
                                  {t("admin.members.idpManaged")}
                                </Badge>
                              ) : null}
                            </span>
                          )}
                        </div>
                        <MemberOrigin member={member} roles={roles.data} />
                      </td>
                      <td
                        {...STACK_ROLES.cell}
                        className="admin-table__muted"
                        data-label={t("admin.members.colTeam")}
                      >
                        <TeamNames teams={member.teams ?? []} />
                      </td>
                      <td
                        {...STACK_ROLES.cell}
                        className="admin-table__muted"
                        data-label={t("admin.members.colSignIn")}
                      >
                        {/* Only those who manage members see how and when others sign in. */}
                        {!canWrite
                          ? "–"
                          : (member.signInProvider ?? t("admin.members.signInPassword"))}
                        {/* Shown instead of the second factor's column where it has no room. */}
                        <span className="admin-members__folded">
                          <SecondFactorBadge summary={member.secondFactor} />
                        </span>
                      </td>
                      <td {...STACK_ROLES.cell} className="admin-members__fold admin-table__nowrap">
                        <SecondFactorBadge summary={member.secondFactor} />
                      </td>
                      <td
                        {...STACK_ROLES.cell}
                        className="admin-table__muted admin-table__nowrap"
                        data-label={t("admin.members.colActive")}
                      >
                        {member.lastActiveAt == null
                          ? "–"
                          : relativeTime(
                              activeFormat,
                              member.lastActiveAt,
                              Date.now(),
                              t("admin.members.justNow"),
                            )}
                      </td>
                      <td {...STACK_ROLES.cell} className="admin-table__actions">
                        {memberEntries(member).length > 0 ? (
                          <ToolbarMenu
                            label={t("admin.members.moreFor", { name: member.name })}
                            icon="more"
                            entries={memberEntries(member)}
                          />
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
                {removed.map((person) => (
                  <tr
                    key={`removed-${person.userId}`}
                    className="admin-table__row"
                    {...STACK_ROLES.row}
                  >
                    <td {...STACK_ROLES.cell}>
                      <div className="admin-person">
                        <PersonAvatar id={person.userId} name={person.name} />
                        <div className="admin-person__text">
                          <span className="admin-person__name">{person.name}</span>
                          <CutText className="admin-table__mono truncate" text={person.email} />
                        </div>
                      </div>
                    </td>
                    <td
                      {...STACK_ROLES.cell}
                      colSpan={5}
                      className="admin-table__muted admin-members__removed"
                    >
                      <Badge>{t("admin.members.removedBadge")}</Badge>{" "}
                      {t("admin.members.removedOrigin", {
                        by: person.byName ?? "–",
                        date: formatDateTime(person.removedAt, dateLocale, timeZone),
                        groups: groupsText(t, person.groups),
                      })}
                    </td>
                    <td {...STACK_ROLES.cell} className="admin-table__actions">
                      {holdsRole(
                        access,
                        person.role === "owner" ? "admin" : person.role,
                        roles.data,
                      ) ? (
                        <Button
                          size="small"
                          aria-label={t("admin.members.readmitNamed", { name: person.name })}
                          aria-disabled={readmit.isPending}
                          onClick={() => {
                            if (!readmit.isPending) {
                              readmit.mutate(person);
                            }
                          }}
                        >
                          {t("admin.members.readmit")}
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
        {withRemoved && removedList.data?.length === 0 ? (
          <p className="admin-empty">{t("admin.members.noneRemoved")}</p>
        ) : null}
        {list.hasMore ? (
          <Button aria-disabled={list.loadingMore} onClick={list.loadMore}>
            {t("admin.common.showMore")}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <Section
      title="admin.members.title"
      lead="admin.members.lead"
      allowed={allowedWhen(access, canRead)}
      actions={
        canWrite || canInvite ? (
          <>
            {canWrite ? (
              <Button variant={canInvite ? "secondary" : "primary"} onClick={() => setAdding(true)}>
                {t("admin.members.add")}
              </Button>
            ) : null}
            {canInvite ? (
              <Button variant="primary" onClick={() => setInviting({ email: "", role: "viewer" })}>
                <Icon name="plus" />
                {t("admin.invitations.invite")}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      <Notice notice={notice.notice} onDismiss={notice.clear} />
      {list.items === undefined || waiting ? (
        <LoadState error={list.query.error} onRetry={() => void list.query.refetch()} />
      ) : (
        <>
          <ListToolbar
            // In the organization's detail the lists are inside a tab already: a select there,
            // never tabs in tabs.
            tabs={
              embedded || lists.length === 1 ? undefined : (
                <Tabs
                  label={t("admin.members.title")}
                  idBase={listsId}
                  value={shown}
                  onChange={showList}
                  tabs={lists.map((name) => ({
                    key: name,
                    label: t(LIST_LABEL[name]),
                    count: counts[name],
                  }))}
                />
              )
            }
            filters={
              shown === "members" && canWrite
                ? {
                    count: withRemoved ? 1 : 0,
                    chosen: t("admin.members.showRemoved"),
                    onReset: () => setWithRemoved(false),
                    controls: (
                      <LabelledSelect
                        label={t("admin.members.show")}
                        value={withRemoved ? "removed" : "members"}
                        onChange={(next) => setWithRemoved(next === "removed")}
                      >
                        <option value="members">{t("admin.members.showActive")}</option>
                        <option value="removed">{t("admin.members.showRemoved")}</option>
                      </LabelledSelect>
                    ),
                  }
                : undefined
            }
          >
            {embedded && lists.length > 1 ? (
              <LabelledSelect
                label={t("admin.members.list")}
                value={shown}
                onChange={(next) => {
                  const chosen = lists.find((name) => name === next);
                  if (chosen !== undefined) {
                    showList(chosen);
                  }
                }}
              >
                {lists.map((name) => (
                  <option key={name} value={name}>
                    {t(LIST_LABEL[name])}
                  </option>
                ))}
              </LabelledSelect>
            ) : undefined}
          </ListToolbar>
          {embedded || lists.length === 1 ? (
            listOf(shown)
          ) : (
            <TabPanel idBase={listsId} value={shown}>
              {listOf(shown)}
            </TabPanel>
          )}
        </>
      )}
      {adding ? (
        <AddMemberDialog
          orgId={orgId}
          onClose={() => setAdding(false)}
          onAdded={async (email) => {
            setAdding(false);
            await refresh();
            notice.show({ message: t("admin.members.added", { email }) });
          }}
          onInvite={
            canInvite
              ? (email, role) => {
                  setAdding(false);
                  setInviting({ email, role });
                }
              : undefined
          }
        />
      ) : null}
      {inviting !== null ? (
        <InviteDialog
          orgId={orgId}
          initialEmail={inviting.email}
          initialRole={inviting.role}
          onClose={() => setInviting(null)}
          onCreated={async ({ items, mailed }) => {
            setInviting(null);
            await queryClient.invalidateQueries({ queryKey: invitationKeys.list(orgId) });
            if (!mailed) {
              setLinks(items);
              return;
            }
            const failed = items.filter((item) => item.invitation.delivery === "failed");
            if (failed.length === 0) {
              notice.show({ message: t("admin.invitations.sent", { count: items.length }) });
            } else {
              notice.showError(
                failed
                  .map((item) =>
                    t("admin.invitations.refused", {
                      email: item.invitation.email,
                      reply: item.invitation.deliveryDetail ?? "",
                    }),
                  )
                  .join(" "),
              );
            }
          }}
        />
      ) : null}
      {links === null ? null : <LinksDialog items={links} onClose={() => setLinks(null)} />}
      {resetting === null ? null : (
        <ResetSecondFactorDialog
          name={resetting.name}
          reset={(reason) => resetMemberSecondFactor(orgId, resetting.userId, reason)}
          onClose={() => setResetting(null)}
          onDone={() => {
            notice.show({ message: t("security.admin.resetDone", { name: resetting.name }) });
            setResetting(null);
            void refresh();
          }}
        />
      )}
      <RemovePictureDialog person={pictureOf} orgId={orgId} onClose={() => setPictureOf(null)} />
      <ConfirmDialog
        open={removing !== null}
        title={t("admin.members.removeTitle")}
        confirmLabel={t("admin.common.remove")}
        busy={remove.isPending}
        error={remove.error === null ? null : memberErrorText(t, remove.error)}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing !== null) {
            remove.mutate(removing);
          }
        }}
      >
        {removing?.userId === me.id
          ? t("admin.members.removeSelfText")
          : (removing?.groups ?? []).length > 0
            ? t("admin.members.removeTextGroups", {
                name: removing?.name ?? "",
                groups: groupsText(t, removing?.groups ?? []),
              })
            : t("admin.members.removeText", { name: removing?.name ?? "" })}
      </ConfirmDialog>
      <ConfirmDialog
        open={ownRole !== null}
        title={t("admin.members.ownRoleTitle")}
        confirmLabel={t("admin.members.ownRoleConfirm")}
        busy={changeRole.isPending}
        error={changeRole.error === null ? null : memberErrorText(t, changeRole.error)}
        onCancel={() => setOwnRole(null)}
        onConfirm={() => {
          if (ownRole !== null) {
            changeRole.mutate({ ...ownRole, undo: false });
          }
        }}
      >
        {t("admin.members.ownRoleText", {
          role: ownRole === null ? "" : roleLabel(t, ownRole.role, roles.data),
        })}
      </ConfirmDialog>
    </Section>
  );
}

/**
 * Under the role: where the membership comes from, and a role lowered by hand against the
 * groups, in words. Empty for those who do not manage members (the fields are absent then).
 */
function MemberOrigin({
  member,
  roles,
}: {
  member: Member;
  roles: Parameters<typeof roleLabel>[2];
}) {
  const { dateLocale, t, timeZone } = useI18n();
  const origin = originText(t, member);
  const lowered = member.lowered;
  if (origin === "" && lowered === undefined) {
    return null;
  }
  return (
    <span className="admin-members__origin">
      {origin === "" ? null : <span>{origin}</span>}
      {lowered === undefined ? null : (
        <span>
          {t("admin.members.lowered", {
            by: lowered.byName ?? "–",
            date: formatDateTime(lowered.at, dateLocale, timeZone),
            role: roleLabel(t, lowered.groupRole, roles),
          })}
        </span>
      )}
    </span>
  );
}

/** Teams listed in a member's row before the rest is counted. */
const TEAMS_SHOWN = 2;

/**
 * A member's teams in one cell: the first two by name and the rest as a count ("+3"), so a
 * member of many teams keeps a short row. The count is a button that opens the whole list in
 * place and closes it again, for the keyboard and for touch as for the pointer.
 */
function TeamNames({ teams }: { teams: readonly string[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (teams.length === 0) {
    return "–";
  }
  const rest = teams.length - TEAMS_SHOWN;
  if (rest <= 0) {
    return teams.join(", ");
  }
  return (
    <span
      className={open ? "admin-members__teams admin-members__teams--open" : "admin-members__teams"}
    >
      <span className="admin-members__team-names" id={listId}>
        {(open ? teams : teams.slice(0, TEAMS_SHOWN)).join(", ")}
      </span>
      <Button
        variant="ghost"
        size="small"
        className="admin-members__more"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        {open ? (
          t("admin.members.teamsLess")
        ) : (
          <>
            {`+${rest}`}
            <span className="visually-hidden">
              {` ${t(rest === 1 ? "admin.members.teamsMoreOne" : "admin.members.teamsMoreMany")}`}
            </span>
          </>
        )}
      </Button>
    </span>
  );
}

/** Why a member's password link did not go out. */
function passwordLinkErrorText(t: ReturnType<typeof useI18n>["t"], error: unknown): string {
  const reason = errorReason(error);
  if (reason?.reason === "mail.reset_unavailable") {
    return t("admin.members.passwordLinkNoMail");
  }
  if (reason?.reason === "mail.reset_password_elsewhere") {
    return t("admin.members.passwordLinkElsewhere");
  }
  // The mail server's own answer (refused recipient, sign-in, ...).
  const said = reason === undefined ? undefined : reasonText(t, reason);
  return said ?? errorText(t, error, MEMBER_ERRORS);
}

function AddMemberDialog({
  orgId,
  onClose,
  onAdded,
  onInvite,
}: {
  orgId: string;
  onClose: () => void;
  onAdded: (email: string) => void;
  /** Hands the address over to an invitation; absent without `users:invite`. */
  onInvite: ((email: string, role: string) => void) | undefined;
}) {
  const { t } = useI18n();
  const access = useAdminAccess();
  const roles = useRoles(access.orgId, access.has("roles:read"));
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  // The account cannot be added directly (another organization, or an unconfirmed address):
  // the person joins only by accepting an invitation.
  const [inviteInstead, setInviteInstead] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const add = useMutation({
    mutationFn: () => addMember(orgId, { email: trimWhitespace(email), role }),
    onSuccess: () => onAdded(trimWhitespace(email)),
    onError: (error) => {
      // Problems with the address belong to its field, where they are announced.
      if (isApiError(error) && error.field === "email") {
        const reason = errorReason(error)?.reason;
        setInviteInstead(reason === "members.invite_instead");
        setEmailError(
          reason === "members.invite_instead"
            ? t(
                onInvite === undefined
                  ? "admin.members.inviteInsteadNoRight"
                  : "admin.members.inviteInstead",
              )
            : errorText(t, error, ADD_MEMBER_ERRORS),
        );
        emailRef.current?.focus();
      }
    },
  });

  function onSubmit() {
    if (!email.includes("@")) {
      setEmailError(t("validation.emailInvalid"));
      emailRef.current?.focus();
      return;
    }
    add.mutate();
  }

  const formError =
    add.error === null || (isApiError(add.error) && add.error.field === "email")
      ? null
      : errorText(t, add.error, ADD_MEMBER_ERRORS);

  return (
    <FormDialog
      title={t("admin.members.addTitle")}
      onClose={onClose}
      initialFocus={emailRef}
      onSubmit={onSubmit}
      submitLabel={t("admin.members.addSubmit")}
      busy={add.isPending}
      error={formError}
    >
      <TextField
        ref={emailRef}
        label={t("admin.members.email")}
        hint={t("admin.members.emailHint")}
        type="email"
        autoComplete="off"
        value={email}
        onValueChange={(value) => {
          setEmail(value);
          setEmailError(undefined);
          setInviteInstead(false);
        }}
        error={emailError}
      />
      {inviteInstead && onInvite !== undefined ? (
        <div>
          <Button onClick={() => onInvite(trimWhitespace(email), role)}>
            {t("admin.members.inviteInsteadAction")}
          </Button>
        </div>
      ) : null}
      <Field label={t("admin.members.role")}>
        <RoleSelect value={role} roles={roles.data} access={access} onChange={setRole} />
      </Field>
    </FormDialog>
  );
}
