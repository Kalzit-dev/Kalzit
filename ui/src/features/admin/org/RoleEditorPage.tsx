import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { isApiError } from "../../../api/client";
import { characterCount, trimWhitespace } from "../../../auth/validation";
import { BackLink } from "../../../components/BackLink";
import { Button } from "../../../components/Button";
import { Checkbox } from "../../../components/Checkbox";
import { Field, Textarea } from "../../../components/Field";
import { Form, FormActions } from "../../../components/Form";
import { Notice as KitNotice } from "../../../components/Notice";
import { TextField } from "../../../components/TextField";
import { useI18n } from "../../../i18n/i18n";
import { followStored } from "../../../lib/keepTyped";
import { useTogether } from "../../../org/useTogether";
import { unsavedText, useLeaveGuard } from "../../../shell/useLeaveGuard";
import { isLocked, ManagedBadge, useManaged } from "../../provisioning/Managed";
import {
  adminKeys,
  createRole,
  listRoles,
  MAX_ROLE_DESCRIPTION,
  type Role,
  type RoleInput,
  type RoleUpdate,
  updateRole,
} from "../api";
import {
  HIDDEN_PERMISSIONS,
  holdsAll,
  isBuiltInRole,
  isKnownPermission,
  lacksComments,
  OWNER_ONLY,
  PERMISSION_GROUPS,
  PERMISSION_TEXT,
  roleLabel,
} from "../catalog";
import { Notice, setFlash, useNotice } from "../components/Notice";
import { LoadState, Section } from "../components/Section";
import { errorText } from "../errors";
import { ROLE_ERRORS } from "../errorTexts";
import { type AdminAccess, allowedWhen, useAdminAccess, useAdminLinks } from "../sections";
import { nameMessage } from "../validation";
import { useRoles } from "./shared";
import "../admin.css";
import { RoleHolders } from "./RoleHolders";

const roleRoute = getRouteApi("/_app/admin/org/roles/$roleId");

/** The role page as a route; keyed, so moving between roles starts with fresh state. */
export function RoleRoutePage() {
  const { roleId } = roleRoute.useParams();
  return <RoleEditorPage key={roleId} roleId={roleId} />;
}

/** A role's permissions, grouped by area; `roleId` "new" starts a new custom role. */
export function RoleEditorPage({ roleId }: { roleId: string }) {
  const { t } = useI18n();
  const access = useAdminAccess();
  const links = useAdminLinks();
  const canRead = access.has("roles:read");
  const roles = useRoles(access.orgId, canRead);
  const isNew = roleId === "new";
  const role = roles.data?.find((candidate) => candidate.id === roleId);

  const back = <BackLink link={{ to: links.roles }}>{t("admin.roles.back")}</BackLink>;

  let heading: string | undefined;
  if (isNew) {
    heading = t("admin.roles.newTitle");
  } else if (role !== undefined) {
    heading = roleLabel(t, role.id, roles.data);
  }

  // A role a provisioning set manages: its permissions are the file's, unless unlocked.
  const managed = useManaged("role", isNew ? undefined : role?.id);
  const badge = <ManagedBadge record={managed} name={heading ?? ""} />;

  const { comments } = useTogether();
  let body = null;
  if (isNew) {
    body = access.has("roles:write") ? (
      <NewRoleForm access={access} />
    ) : (
      <p className="admin-empty">{t("admin.forbidden.section")}</p>
    );
  } else if (roles.data === undefined) {
    body = <LoadState error={roles.error} onRetry={() => void roles.refetch()} />;
  } else if (role === undefined) {
    body = <p className="admin-empty">{t("admin.roles.notFound")}</p>;
  } else if (role.builtin) {
    body = <ReadOnlyRole role={role} reason={t("admin.roles.builtinReadOnly")} />;
  } else if (isLocked(managed)) {
    body = (
      <>
        {badge}
        <ReadOnlyRole role={role} reason={role.description} />
      </>
    );
  } else if (!access.has("roles:write")) {
    body = <ReadOnlyRole role={role} reason={role.description} />;
  } else if (!holdsAll(access.has, role.permissions)) {
    // Changing a role also needs holding what it has now (docs/api/access.md, Roles).
    body = <ReadOnlyRole role={role} reason={t("admin.roles.aboveYou")} />;
  } else {
    body = (
      <>
        {badge}
        <EditRole role={role} access={access} />
      </>
    );
  }

  return (
    <Section
      title="admin.roles.title"
      heading={heading}
      back={back}
      allowed={allowedWhen(access, canRead)}
    >
      {comments && role !== undefined && lacksComments(role) ? (
        <KitNotice>{t("admin.roles.noCommentsHint", { permission: "comments:write" })}</KitNotice>
      ) : null}
      {body}
      {/* Who holds it, with moving several to another role at once (RG-43). */}
      {role === undefined || isNew || roles.data === undefined ? null : (
        <RoleHolders role={role} roles={roles.data} access={access} />
      )}
    </Section>
  );
}

function ReadOnlyRole({ role, reason }: { role: Role; reason: string }) {
  return (
    <>
      {reason === "" ? null : <p className="admin-section__lead">{reason}</p>}
      <PermissionPicker
        selected={role.permissions}
        isAllowed={() => false}
        readOnly
        onToggle={() => undefined}
      />
    </>
  );
}

function useNameError() {
  const { t } = useI18n();
  return (name: string) => {
    const problem = nameMessage(name);
    if (problem !== undefined) {
      return t(problem.key, problem.params);
    }
    // The server refuses the names of the built-in roles in any case (routes/roles.rs).
    return isBuiltInRole(trimWhitespace(name).toLowerCase())
      ? t("admin.roles.nameBuiltin")
      : undefined;
  };
}

function descriptionError(t: ReturnType<typeof useI18n>["t"], description: string) {
  return characterCount(description.trim()) > MAX_ROLE_DESCRIPTION
    ? t("validation.tooLong", { count: MAX_ROLE_DESCRIPTION })
    : undefined;
}

/** Whether the permission may be added: held by the user, and not one only owners have. */
function grantable(access: AdminAccess, permission: string): boolean {
  return (
    isKnownPermission(permission) && access.has(permission) && !OWNER_ONLY.includes(permission)
  );
}

/** The server error for the name or description field, if it names one of them. */
function fieldOf(error: unknown): "name" | "description" | undefined {
  if (!isApiError(error)) {
    return undefined;
  }
  return error.field === "name" || error.field === "description" ? error.field : undefined;
}

function NewRoleForm({ access }: { access: AdminAccess }) {
  const { t } = useI18n();
  const orgId = access.orgId ?? "";
  const navigate = useNavigate();
  const links = useAdminLinks();
  const queryClient = useQueryClient();
  const nameText = useNameError();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<string[]>([]);
  const [errors, setErrors] = useState<{
    name?: string | undefined;
    description?: string | undefined;
  }>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const filled = [name.trim() !== "", description.trim() !== "", permissions.length > 0].filter(
    Boolean,
  ).length;
  const leave = useLeaveGuard(filled > 0, unsavedText(t, filled));
  const create = useMutation({
    mutationFn: (input: RoleInput) => createRole(orgId, input),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.roles(orgId) });
      setFlash({ message: t("admin.roles.created", { name: created.name }) });
      leave.release();
      await navigate({ to: links.role(created.id) });
    },
    onError: (error) => {
      const field = fieldOf(error);
      if (field !== undefined) {
        setErrors({ [field]: errorText(t, error, ROLE_ERRORS) });
        (field === "name" ? nameRef : descriptionRef).current?.focus();
      }
    },
  });

  function submit() {
    if (create.isPending) {
      return;
    }
    const found = { name: nameText(name), description: descriptionError(t, description) };
    setErrors(found);
    if (found.name !== undefined) {
      nameRef.current?.focus();
      return;
    }
    if (found.description !== undefined) {
      descriptionRef.current?.focus();
      return;
    }
    create.mutate({ name: trimWhitespace(name), description: description.trim(), permissions });
  }

  const formError =
    create.error === null || fieldOf(create.error) !== undefined
      ? null
      : errorText(t, create.error, ROLE_ERRORS);

  return (
    <Form className="admin-form" onSubmit={submit}>
      {leave.dialog}
      <TextField
        ref={nameRef}
        label={t("admin.roles.name")}
        value={name}
        autoComplete="off"
        onValueChange={(value) => {
          setName(value);
          setErrors({ ...errors, name: undefined });
        }}
        error={errors.name}
      />
      <DescriptionField
        ref={descriptionRef}
        value={description}
        error={errors.description}
        onChange={(value) => {
          setDescription(value);
          setErrors({ ...errors, description: undefined });
        }}
      />
      <PermissionPicker
        selected={permissions}
        isAllowed={(permission) => grantable(access, permission)}
        onToggle={(permission) =>
          setPermissions(
            permissions.includes(permission)
              ? permissions.filter((p) => p !== permission)
              : [...permissions, permission],
          )
        }
      />
      {formError === null ? null : (
        <KitNotice tone="danger" role="alert">
          {formError}
        </KitNotice>
      )}
      <FormActions>
        <Button variant="primary" type="submit" aria-disabled={create.isPending}>
          {t("admin.roles.createSubmit")}
        </Button>
      </FormActions>
    </Form>
  );
}

/** Undo found the role changed by someone else since the change it would revert. */
class ChangedMeanwhile extends Error {}

function sameRole(a: RoleInput, b: RoleInput): boolean {
  return (
    a.name === b.name &&
    a.description === b.description &&
    [...a.permissions].sort().join(" ") === [...b.permissions].sort().join(" ")
  );
}

function inputOf(role: Role): RoleInput {
  return { name: role.name, description: role.description, permissions: role.permissions };
}

/** Permissions given (true) or taken (false). */
type Toggles = Readonly<Record<string, boolean>>;

/** A change as it was made; permissions by what was ticked, so several add up. */
interface RoleChange {
  name?: string;
  description?: string;
  toggles?: Toggles;
}

function withToggles(permissions: readonly string[], toggles: Toggles): string[] {
  return [
    ...permissions.filter((permission) => toggles[permission] !== false),
    ...Object.keys(toggles).filter((p) => toggles[p] === true && !permissions.includes(p)),
  ];
}

/** What a change sends: of the permissions only what was ticked, never the page's whole list. */
function updateOf({ toggles, ...texts }: RoleChange): RoleUpdate {
  if (toggles === undefined) {
    return texts;
  }
  const ticked = (on: boolean) => Object.keys(toggles).filter((p) => toggles[p] === on);
  return { ...texts, addPermissions: ticked(true), removePermissions: ticked(false) };
}

/** The change that takes `change` back, for a role that was `before`. */
function inverseOf(change: RoleChange, before: RoleInput): RoleChange {
  return {
    ...(change.name === undefined ? {} : { name: before.name }),
    ...(change.description === undefined ? {} : { description: before.description }),
    ...(change.toggles === undefined
      ? {}
      : {
          toggles: Object.fromEntries(
            Object.keys(change.toggles).map((p) => [p, before.permissions.includes(p)]),
          ),
        }),
  };
}

/**
 * An existing custom role the user holds every permission of. Each change is saved at once and
 * can be undone; name and description save when the field is left or Enter is pressed. A save
 * sends only what was changed, so what someone else changed on the role stays; undo first
 * re-reads the role and refuses when someone changed it since.
 */
function EditRole({ role, access }: { role: Role; access: AdminAccess }) {
  const { t } = useI18n();
  const orgId = access.orgId ?? "";
  const queryClient = useQueryClient();
  const notice = useNotice();
  const nameText = useNameError();
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description);
  const [errors, setErrors] = useState<{
    name?: string | undefined;
    description?: string | undefined;
  }>({});
  // Each field follows its own stored text when that changes (a save, an undo, someone else's
  // change), never over what is being typed.
  const [shown, setShown] = useState({ name: role.name, description: role.description });
  if (shown.name !== role.name || shown.description !== role.description) {
    setShown({ name: role.name, description: role.description });
    setName(followStored(name, shown.name, role.name));
    setDescription(followStored(description, shown.description, role.description));
  }
  // The boxes ticked and not stored yet: they show at once, and the next one comes on top.
  const [toggles, setToggles] = useState<Toggles>({});
  const permissions = withToggles(role.permissions, toggles);
  // What was last sent, so Enter followed by leaving the field does not save the same twice.
  const lastSent = useRef<RoleInput | null>(null);
  // A change made while a save is on its way; sent when that save ends, the latest value winning.
  const queued = useRef<RoleChange | null>(null);

  const save = useMutation({
    mutationFn: async (input: { change: RoleChange; before: RoleInput; expected?: RoleInput }) => {
      if (input.expected !== undefined) {
        const current = (await listRoles(orgId)).find((candidate) => candidate.id === role.id);
        if (current === undefined || !sameRole(inputOf(current), input.expected)) {
          throw new ChangedMeanwhile();
        }
      }
      return updateRole(orgId, role.id, updateOf(input.change));
    },
    onSuccess: async (saved, { change, before, expected }) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.org(orgId) });
      lastSent.current = null;
      const message = t(expected === undefined ? "admin.roles.saved" : "admin.roles.restored", {
        name: saved.name,
      });
      if (expected !== undefined) {
        notice.show({ message });
        return;
      }
      // Undo puts back the fields this change touched, if the role is still as saved here.
      const after = inputOf(saved);
      notice.show({
        message,
        undo: () =>
          save.mutate({ change: inverseOf(change, before), before: after, expected: after }),
      });
    },
    onError: async (error) => {
      lastSent.current = null;
      if (error instanceof ChangedMeanwhile) {
        await queryClient.invalidateQueries({ queryKey: adminKeys.roles(orgId) });
        notice.showError(t("admin.common.changedMeanwhile"));
        return;
      }
      const field = fieldOf(error);
      if (field !== undefined) {
        setErrors({ [field]: errorText(t, error, ROLE_ERRORS) });
        return;
      }
      notice.showError(errorText(t, error, ROLE_ERRORS));
    },
    // Stored or refused: only what still waits is shown on top of the stored role.
    onSettled: () => setToggles(queued.current?.toggles ?? {}),
  });

  /** The role as it is stored now; the page shows it a moment later when a save just ended. */
  function storedNow(): RoleInput {
    const now = queryClient
      .getQueryData<readonly Role[]>(adminKeys.roles(orgId))
      ?.find((candidate) => candidate.id === role.id);
    return inputOf(now ?? role);
  }

  function apply(change: RoleChange) {
    const { toggles: ticked, ...texts } = change;
    if (save.isPending) {
      queued.current = {
        ...queued.current,
        ...texts,
        ...(ticked === undefined ? {} : { toggles: { ...queued.current?.toggles, ...ticked } }),
      };
      return;
    }
    const stored = storedNow();
    const next = {
      ...stored,
      ...texts,
      ...(ticked === undefined ? {} : { permissions: withToggles(stored.permissions, ticked) }),
    };
    if (sameRole(next, stored)) {
      setToggles({});
      return;
    }
    if (lastSent.current !== null && sameRole(next, lastSent.current)) {
      return;
    }
    lastSent.current = next;
    save.mutate({ change, before: stored });
  }

  // Runs after the render that ends the save, so the queued change compares with the stored role.
  const saving = save.isPending;
  useEffect(() => {
    if (saving || queued.current === null) {
      return;
    }
    const change = queued.current;
    queued.current = null;
    apply(change);
  });

  function commitName() {
    const problem = nameText(name);
    setErrors({ ...errors, name: problem });
    if (problem === undefined) {
      apply({ name: trimWhitespace(name) });
    }
  }

  function commitDescription() {
    const problem = descriptionError(t, description);
    setErrors({ ...errors, description: problem });
    if (problem === undefined) {
      apply({ description: description.trim() });
    }
  }

  return (
    <Form className="admin-form">
      <Notice notice={notice.notice} onDismiss={notice.clear} />
      <TextField
        label={t("admin.roles.name")}
        value={name}
        autoComplete="off"
        onValueChange={(value) => {
          setName(value);
          setErrors({ ...errors, name: undefined });
        }}
        onBlur={commitName}
        onKeyDown={(event) => {
          // Enter also confirms an input method's candidate; that must not save.
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            commitName();
          }
        }}
        error={errors.name}
      />
      <DescriptionField
        value={description}
        error={errors.description}
        onChange={(value) => {
          setDescription(value);
          setErrors({ ...errors, description: undefined });
        }}
        onBlur={commitDescription}
      />
      <PermissionPicker
        selected={permissions}
        // Taken and not stored yet, it may be given back: the role still holds it.
        isAllowed={(permission) =>
          grantable(access, permission) || role.permissions.includes(permission)
        }
        onToggle={(permission) => {
          const ticked = { [permission]: !permissions.includes(permission) };
          setToggles({ ...toggles, ...ticked });
          apply({ toggles: ticked });
        }}
      />
    </Form>
  );
}

/** The role description: several lines, at most 500 characters, with the count shown. */
function DescriptionField({
  value,
  error,
  onChange,
  onBlur,
  ref,
}: {
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
  onBlur?: () => void;
  ref?: Ref<HTMLTextAreaElement>;
}) {
  const { t } = useI18n();
  const count = characterCount(value.trim());
  return (
    <Field
      label={t("admin.roles.description")}
      hint={t("admin.roles.descriptionCount", { count, max: MAX_ROLE_DESCRIPTION })}
      error={error}
    >
      <Textarea
        ref={ref}
        className="admin-textarea"
        value={value}
        rows={3}
        onChange={(event) => onChange(event.currentTarget.value)}
        onBlur={onBlur}
      />
    </Field>
  );
}

/**
 * The permission catalog grouped by area, with what each permission allows. Permissions the user
 * does not hold, and those only the owner role has, cannot be added.
 */
function PermissionPicker({
  selected,
  isAllowed,
  onToggle,
  readOnly = false,
}: {
  selected: readonly string[];
  isAllowed: (permission: string) => boolean;
  onToggle: (permission: string) => void;
  readOnly?: boolean;
}) {
  const { t } = useI18n();
  const unknown = selected.filter((permission) => !isKnownPermission(permission));
  return (
    <div className="admin-permissions">
      {PERMISSION_GROUPS.map((group) => (
        <PermissionGroupView key={group.title} title={t(group.title)}>
          {group.permissions
            .filter((p) => !HIDDEN_PERMISSIONS.has(p))
            .map((permission) => {
              const checked = selected.includes(permission);
              const blocked = !checked && !isAllowed(permission);
              let note: string | undefined;
              if (!readOnly && blocked) {
                note = t(
                  OWNER_ONLY.includes(permission) ? "admin.roles.ownerOnly" : "admin.roles.notHeld",
                );
              }
              return (
                <PermissionRow
                  key={permission}
                  permission={permission}
                  text={t(PERMISSION_TEXT[permission])}
                  checked={checked}
                  disabled={readOnly || blocked}
                  note={note}
                  onToggle={() => onToggle(permission)}
                />
              );
            })}
        </PermissionGroupView>
      ))}
      {unknown.length === 0 ? null : (
        <PermissionGroupView title={t("admin.permissionGroup.other")}>
          {unknown.map((permission) => (
            <PermissionRow
              key={permission}
              permission={permission}
              text={t("admin.roles.unknownPermission")}
              checked
              disabled
              onToggle={() => undefined}
            />
          ))}
        </PermissionGroupView>
      )}
    </div>
  );
}

function PermissionGroupView({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="admin-fieldset admin-permissions__group">
      <legend className="admin-permissions__title">{title}</legend>
      {children}
    </fieldset>
  );
}

function PermissionRow({
  permission,
  text,
  checked,
  disabled,
  note,
  onToggle,
}: {
  permission: string;
  text: string;
  checked: boolean;
  disabled: boolean;
  note?: string | undefined;
  onToggle: () => void;
}) {
  return (
    <Checkbox
      checked={checked}
      disabled={disabled}
      onChange={onToggle}
      label={<code>{permission}</code>}
      description={
        <>
          {text}
          {note === undefined ? null : <span className="admin-permission__note"> {note}</span>}
        </>
      }
    />
  );
}
