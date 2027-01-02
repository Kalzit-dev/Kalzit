import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { isApiError } from "../../../api/client";
import { Button, buttonClass } from "../../../components/Button";
import { ConfirmDialog, Dialog, DialogText, FormDialog } from "../../../components/Dialog";
import { EmptyState } from "../../../components/EmptyState";
import { Field, Input, Textarea } from "../../../components/Field";
import { Hint } from "../../../components/Hint";
import { Icon } from "../../../components/Icon";
import { shareColumns } from "../../../components/ListArea";
import { type Translate, useI18n } from "../../../i18n/i18n";
import { writeClipboard } from "../../../lib/clipboard";
import { KEYS_SLOT, KeysInText } from "../../../shortcuts/Keys";
import { errorReason } from "../../datasources/reasons";
import { adminKeys, listTeams, MAX_PAGE_SIZE } from "../api";
import { roleLabel } from "../catalog";
import { formatDateTime } from "../components/format";
import { JUST_ASKED_MS, usePagedList } from "../components/lists";
import { useNotice } from "../components/Notice";
import { PagedSelect } from "../components/PagedSelect";
import { useRowKeys } from "../components/rows";
import { LoadState } from "../components/Section";
import { errorText } from "../errors";
import {
  createInvitations,
  type Invitation,
  type IssuedInvitation,
  invitationKeys,
  invitationLink,
  listInvitations,
  looksLikeEmail,
  MAX_INVITE_EMAILS,
  resendInvitation,
  revokeInvitation,
  splitEmails,
} from "../invitationsApi";
import { useAdminAccess } from "../sections";
import { RoleSelect, useRoles } from "./shared";
import "../admin.css";
import "./invitations.css";
import { TableScroll } from "../../../components/Table";

const DAY_MS = 86_400_000;

/**
 * The text of a refused invitation request: the address the server names, the missing public
 * address, or what the caller may not give.
 */
export function invitationErrorText(t: Translate, error: unknown): string {
  const reason = errorReason(error);
  const email = reason?.params?.email ?? "";
  switch (reason?.reason) {
    case "mail.address_invalid":
      return t("admin.invitations.emailInvalid", { email });
    case "mail.invite_already_member":
      return t("admin.invitations.alreadyMember", { email });
    case "mail.invite_pending":
      return t("admin.invitations.alreadyInvited", { email });
    case "mail.public_url_missing":
      return t("admin.invitations.publicUrlMissing");
    case "mail.invite_role_gone":
      return t("admin.invitations.roleGone");
    case "mail.invite_expired":
      return t("admin.invitations.expiredCopy");
    case "mail.invite_link_unavailable":
      return t("admin.invitations.linkUnavailable");
    default:
      return errorText(t, error, { forbidden: "admin.members.cannotGrant" });
  }
}

/**
 * Open invitations, a list of its own beside the members (board
 * docs/design/blueprint/Identity.dc.html, frame 7): each with its role and team, who invited, how
 * long it is valid and how its mail went, and the actions "Copy link", "Send again" and "Revoke";
 * expired ones are invited again or removed.
 */
export function PendingInvitations({
  orgId,
  onLinks,
}: {
  orgId: string;
  /** Shows links to pass on (no mail server). */
  onLinks: (items: IssuedInvitation[]) => void;
}) {
  const { dateLocale, t, timeZone } = useI18n();
  const access = useAdminAccess();
  const queryClient = useQueryClient();
  const roles = useRoles(access.orgId, access.has("roles:read"));
  const notice = useNotice();
  const list = usePagedList(
    invitationKeys.list(orgId),
    (cursor) => listInvitations(orgId, cursor),
    access.has("users:invite"),
    false,
    JUST_ASKED_MS,
  );
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const items = list.items ?? [];
  const keys = useRowKeys(items.length);

  const refresh = () => queryClient.invalidateQueries({ queryKey: invitationKeys.list(orgId) });

  const copy = useMutation({
    mutationFn: (invitation: Invitation) => invitationLink(orgId, invitation.id),
    onSuccess: async ({ link }, invitation) => {
      if (await writeClipboard(link)) {
        notice.show({ message: t("admin.invitations.copied") });
      } else {
        // Without a clipboard (plain HTTP), the link is shown to copy by hand.
        onLinks([{ invitation, link }]);
      }
    },
    onError: (error) => notice.showError(invitationErrorText(t, error)),
  });
  const resend = useMutation({
    mutationFn: (invitation: Invitation) => resendInvitation(orgId, invitation.id),
    onSuccess: async (issued) => {
      await refresh();
      const { invitation, link } = issued;
      if (link !== null) {
        onLinks([issued]);
      } else if (invitation.delivery === "failed") {
        notice.showError(
          t("admin.invitations.refused", {
            email: invitation.email,
            reply: invitation.deliveryDetail ?? "",
          }),
        );
      } else {
        notice.show({ message: t("admin.invitations.resent", { email: invitation.email }) });
      }
    },
    onError: (error) => notice.showError(invitationErrorText(t, error)),
  });
  const revoke = useMutation({
    mutationFn: (invitation: Invitation) => revokeInvitation(orgId, invitation.id),
    onSuccess: async (_, invitation) => {
      setRevoking(null);
      await refresh();
      notice.show({
        message:
          invitation.state === "expired"
            ? t("admin.invitations.removed", { email: invitation.email })
            : t("admin.invitations.revoked", { email: invitation.email }),
      });
    },
    onError: (error) => {
      // An expired invitation is removed without the question that would show it.
      if (revoking === null) {
        notice.showError(invitationErrorText(t, error));
        revoke.reset();
      }
    },
  });

  if (items.length === 0) {
    return list.query.isError ? (
      <LoadState error={list.query.error} onRetry={() => void list.query.refetch()} />
    ) : (
      <EmptyState icon="mail" title={t("admin.invitations.none")}>
        {t("admin.invitations.noneText")}
      </EmptyState>
    );
  }
  return (
    <div className="invitations">
      <Hint>{t("admin.invitations.lead")}</Hint>
      <div className="admin-table-card">
        <TableScroll title={t("admin.invitations.title")}>
          <table
            ref={shareColumns}
            data-columns=""
            className="admin-table"
            aria-label={t("admin.invitations.title")}
          >
            <thead>
              <tr>
                <th data-share="name" scope="col">
                  {t("admin.invitations.colEmail")}
                </th>
                <th scope="col">{t("admin.invitations.colRole")}</th>
                <th scope="col">{t("admin.invitations.colInvitedBy")}</th>
                <th scope="col">{t("admin.invitations.colValid")}</th>
                <th scope="col">{t("admin.invitations.colMail")}</th>
                <th data-share="fit" scope="col">
                  <span className="visually-hidden">{t("admin.members.colActions")}</span>
                </th>
              </tr>
            </thead>
            <tbody {...keys.listProps}>
              {items.map((invitation, index) => {
                const expired = invitation.state === "expired";
                const role = roleLabel(t, invitation.role, roles.data);
                const days = Math.max(1, Math.ceil((invitation.expiresAt - Date.now()) / DAY_MS));
                return (
                  <tr key={invitation.id} className="admin-table__row" {...keys.rowProps(index)}>
                    <td className="invitations__email">{invitation.email}</td>
                    <td>
                      {invitation.teamName === null
                        ? role
                        : t("admin.invitations.roleTeam", { role, team: invitation.teamName })}
                    </td>
                    <td className="admin-table__muted">{invitation.invitedByName ?? "–"}</td>
                    <td
                      className={
                        expired ? "admin-table__muted admin-table__nowrap" : "admin-table__nowrap"
                      }
                      title={
                        expired
                          ? undefined
                          : t("admin.invitations.validUntil", {
                              date: formatDateTime(invitation.expiresAt, dateLocale, timeZone),
                            })
                      }
                    >
                      {expired
                        ? t("admin.invitations.expired")
                        : days === 1
                          ? t("admin.invitations.dayLeft")
                          : t("admin.invitations.daysLeft", { count: days })}
                    </td>
                    <td>{expired ? "–" : <Delivery invitation={invitation} />}</td>
                    <td className="admin-table__actions">
                      <div className="admin-row__actions">
                        {expired ? (
                          <>
                            <Button
                              size="small"
                              aria-label={t("admin.invitations.reinviteNamed", {
                                email: invitation.email,
                              })}
                              aria-disabled={resend.isPending}
                              onClick={() => {
                                if (!resend.isPending) resend.mutate(invitation);
                              }}
                            >
                              {t("admin.invitations.reinvite")}
                            </Button>
                            <Button
                              variant="ghost"
                              size="small"
                              aria-label={t("admin.invitations.removeNamed", {
                                email: invitation.email,
                              })}
                              onClick={() => revoke.mutate(invitation)}
                            >
                              {t("admin.invitations.remove")}
                            </Button>
                          </>
                        ) : (
                          <>
                            {/* Only a link to pass on is shown again; a mailed one is sent again. */}
                            {invitation.delivery !== "none" ? null : (
                              <Button
                                variant="ghost"
                                size="small"
                                aria-label={t("admin.invitations.copyLinkNamed", {
                                  email: invitation.email,
                                })}
                                aria-disabled={copy.isPending}
                                onClick={() => {
                                  if (!copy.isPending) copy.mutate(invitation);
                                }}
                              >
                                <Icon name="copy" />
                                {t("admin.invitations.copyLink")}
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="small"
                              aria-label={t("admin.invitations.resendNamed", {
                                email: invitation.email,
                              })}
                              aria-disabled={resend.isPending}
                              onClick={() => {
                                if (!resend.isPending) resend.mutate(invitation);
                              }}
                            >
                              {t("admin.invitations.resend")}
                            </Button>
                            <Button
                              variant="ghost-danger"
                              size="small"
                              className="admin-danger-text"
                              aria-label={t("admin.invitations.revokeNamed", {
                                email: invitation.email,
                              })}
                              onClick={() => {
                                revoke.reset();
                                setRevoking(invitation);
                              }}
                            >
                              {t("admin.invitations.revoke")}
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      </div>
      {list.hasMore ? (
        <Button aria-disabled={list.loadingMore} onClick={list.loadMore}>
          {t("admin.common.showMore")}
        </Button>
      ) : null}
      <ConfirmDialog
        open={revoking !== null}
        title={t("admin.invitations.revokeTitle")}
        confirmLabel={t("admin.invitations.revoke")}
        busy={revoke.isPending}
        error={revoke.error === null ? null : errorText(t, revoke.error)}
        onCancel={() => setRevoking(null)}
        onConfirm={() => {
          if (revoking !== null) revoke.mutate(revoking);
        }}
      >
        {t("admin.invitations.revokeText", { email: revoking?.email ?? "" })}
      </ConfirmDialog>
    </div>
  );
}

/** How the invitation's mail went: text and icon, never color alone. */
function Delivery({ invitation }: { invitation: Invitation }) {
  const { t } = useI18n();
  switch (invitation.delivery) {
    case "sent":
      return (
        <span className="invitations__delivery">
          <Icon name="check" />
          {t("admin.invitations.delivery.sent")}
        </span>
      );
    case "failed":
      return (
        <span
          className="invitations__delivery invitations__delivery--failed"
          title={invitation.deliveryDetail ?? undefined}
        >
          <Icon name="alert" />
          {t("admin.invitations.delivery.failed")}
          {invitation.deliveryDetail === null ? null : (
            <span className="invitations__detail">{invitation.deliveryDetail}</span>
          )}
        </span>
      );
    case "pending":
      return (
        <span className="invitations__delivery">
          <Icon name="clock" />
          {t("admin.invitations.delivery.pending")}
        </span>
      );
    case "none":
      return (
        <span className="invitations__delivery">
          <Icon name="link" />
          {t("admin.invitations.delivery.none")}
        </span>
      );
  }
}

/**
 * "Invite people" (frame 7B): addresses separated by comma, space or line break, a role within
 * what the caller holds, and a team if they may change teams.
 */
export function InviteDialog({
  orgId,
  initialEmail = "",
  initialRole = "viewer",
  onClose,
  onCreated,
}: {
  orgId: string;
  /** Filled in when "Add member" sends the admin here for a person who has an account. */
  initialEmail?: string;
  initialRole?: string;
  onClose: () => void;
  onCreated: (created: { items: IssuedInvitation[]; mailed: boolean }) => void;
}) {
  const { t } = useI18n();
  const access = useAdminAccess();
  const roles = useRoles(access.orgId, access.has("roles:read"));
  const mayTeam = access.has("teams:members") && access.has("teams:read");
  // The same paged list as every other team picker: one cache entry, one shape.
  const teams = usePagedList(
    [...adminKeys.teams(orgId), "picker"],
    (cursor) => listTeams(orgId, cursor, MAX_PAGE_SIZE),
    mayTeam,
  );
  const [raw, setRaw] = useState(initialEmail);
  const [role, setRole] = useState(initialRole);
  const [team, setTeam] = useState("");
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const emailsRef = useRef<HTMLTextAreaElement>(null);
  const teamId = useId();
  const emails = splitEmails(raw);
  const create = useMutation({
    mutationFn: () =>
      createInvitations(orgId, { emails, role, ...(team === "" ? {} : { teamId: team }) }),
    onSuccess: onCreated,
    onError: (error) => {
      if (isApiError(error) && error.field === "emails") {
        setEmailError(invitationErrorText(t, error));
        emailsRef.current?.focus();
      }
    },
  });

  function onSubmit() {
    const wrong = emails.find((email) => !looksLikeEmail(email));
    if (emails.length === 0) {
      setEmailError(t("admin.invitations.emailsRequired"));
    } else if (wrong !== undefined) {
      setEmailError(t("admin.invitations.emailInvalid", { email: wrong }));
    } else if (emails.length > MAX_INVITE_EMAILS) {
      setEmailError(t("admin.invitations.tooMany", { count: MAX_INVITE_EMAILS }));
    } else {
      create.mutate();
      return;
    }
    emailsRef.current?.focus();
  }

  const formError =
    create.error === null || (isApiError(create.error) && create.error.field === "emails")
      ? null
      : invitationErrorText(t, create.error);

  return (
    <FormDialog
      title={t("admin.invitations.dialogTitle")}
      onClose={onClose}
      initialFocus={emailsRef}
      onSubmit={onSubmit}
      submitLabel={
        emails.length > 1
          ? t("admin.invitations.submitMany", { count: emails.length })
          : t("admin.invitations.submit")
      }
      busy={create.isPending}
      error={formError}
    >
      <Field
        label={t("admin.invitations.emails")}
        hint={
          <KeysInText
            text={t("admin.invitations.emailsHint", { keys: KEYS_SLOT })}
            id="field.confirm"
          />
        }
        error={emailError}
      >
        <Textarea
          ref={emailsRef}
          className="admin-textarea"
          rows={3}
          spellCheck={false}
          autoCapitalize="none"
          value={raw}
          onChange={(event) => {
            setRaw(event.currentTarget.value);
            setEmailError(undefined);
          }}
        />
      </Field>
      <div className="invitations__pair">
        <Field label={t("admin.members.role")}>
          <RoleSelect value={role} roles={roles.data} access={access} onChange={setRole} />
        </Field>
        {mayTeam ? (
          <Field id={teamId} label={t("admin.invitations.team")}>
            <PagedSelect
              id={teamId}
              value={team}
              onChange={setTeam}
              anyLabel={t("admin.invitations.noTeam")}
              {...teams.picker((option) => ({ id: option.id, label: option.name }))}
            />
          </Field>
        ) : null}
      </div>
    </FormDialog>
  );
}

/**
 * Links to pass on when no mail server is set up (frame 7C): each with its own Copy button; they
 * can be copied again later from the open invitations.
 */
export function LinksDialog({
  items,
  onClose,
}: {
  items: IssuedInvitation[];
  onClose: () => void;
}) {
  const { dateLocale, t, timeZone } = useI18n();
  const access = useAdminAccess();
  const notice = useNotice();
  const first = items[0]?.invitation;
  // Information only: the X in the title line is its one way out, no button at the bottom.
  return (
    <Dialog open title={t("admin.invitations.createdTitle")} onClose={onClose}>
      <DialogText>
        {t("admin.invitations.createdText", {
          date: first === undefined ? "" : formatDateTime(first.expiresAt, dateLocale, timeZone),
        })}
      </DialogText>
      <ul className="invitations__links">
        {items.map(({ invitation, link }) =>
          link === null ? null : (
            <li key={invitation.id}>
              <LinkRow
                email={invitation.email}
                link={link}
                onCopied={() => notice.show({ message: t("admin.invitations.copied") })}
              />
            </li>
          ),
        )}
      </ul>
      <Hint>
        {t("admin.invitations.laterNote")}{" "}
        {access.isServerAdmin ? (
          <Link
            to="/admin/server/$section"
            params={{ section: "email" }}
            className={buttonClass({ variant: "link" })}
          >
            {t("admin.invitations.setUpMail")}
          </Link>
        ) : null}
      </Hint>
    </Dialog>
  );
}

function LinkRow({ email, link, onCopied }: { email: string; link: string; onCopied: () => void }) {
  const { t } = useI18n();
  return (
    <Field label={t("admin.invitations.linkFor", { email })}>
      <div className="invitations__link">
        <Input mono readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
        <Button
          aria-label={t("admin.invitations.copyNamed", { email })}
          onClick={async () => {
            if (await writeClipboard(link)) onCopied();
          }}
        >
          <Icon name="copy" />
          {t("admin.invitations.copy")}
        </Button>
      </div>
    </Field>
  );
}
