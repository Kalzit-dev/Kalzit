import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { Provisioned, ResourceKind } from "../../api/generated/shapes";
import { BadgeButton } from "../../components/Badge";
import { Button, buttonClass } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Icon } from "../../components/Icon";
import { Notice } from "../../components/Notice";
import { Popover } from "../../components/Popover";
import { type MessageKey, useI18n } from "../../i18n/i18n";
import { zoneOption } from "../../lib/timeSettings";
import { showToast } from "../../lib/toasts";
import { useCurrentOrg } from "../../org/useOrg";
import { useAdminAccess } from "../admin/sections";
import { errorMessage } from "../dashboards/ui/errors";
import { PROVISIONING_KEY, unlockResource } from "./api";
import "../dashboards/ui/shared.css";
import "./provisioning.css";
import { type DateLocale, dateTimeFormat } from "../../lib/regionalFormat";

const KIND_TEXT: Record<ResourceKind, MessageKey> = {
  dashboard: "provisioning.managed.dashboard",
  datasource: "provisioning.managed.datasource",
  role: "provisioning.managed.role",
  alertRule: "provisioning.managed.alertRule",
};

/** What stays in the UI although the files own the resource. */
const OUTSIDE_TEXT: Record<ResourceKind, MessageKey> = {
  dashboard: "provisioning.outside.dashboard",
  datasource: "provisioning.outside.datasource",
  role: "provisioning.outside.role",
  alertRule: "provisioning.outside.alertRule",
};

function dateTime(ms: number, dateLocale: DateLocale, zone: string | null): string {
  return dateTimeFormat(dateLocale, {
    dateStyle: "medium",
    timeStyle: "short",
    ...zoneOption(zone),
  }).format(ms);
}

/** The words of the badge: managed, unlocked until the next apply, or without its file. */
export function managedLabel(record: Provisioned): MessageKey {
  if (record.unlockedAt !== null) return "provisioning.badge.unlocked";
  return "provisioning.badge.managed";
}

/**
 * "Aus Dateien verwaltet" (board Provisioning.dc.html, frames 5 and 6): a quiet badge that opens
 * a field with the set, the file and the last apply, and for organization admins the way to
 * unlock the resource in an emergency. `compact` is the short word for a list row.
 */
export function ManagedBadge({
  record,
  name,
  compact,
}: {
  record: Provisioned;
  name: string;
  compact: boolean;
}) {
  const { dateLocale, t, timeZone } = useI18n();
  // The organization the page works on (`useRecords` in Managed.tsx); its provisioning page is
  // linked only when that is the current one.
  const access = useAdminAccess();
  const current = useCurrentOrg();
  const popoverId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [unlocking, setUnlocking] = useState(false);

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  const unlocked = record.unlockedAt !== null;
  const label = compact
    ? t(unlocked ? "provisioning.badge.fileUnlocked" : "provisioning.badge.file")
    : t(managedLabel(record));
  return (
    <span className="managed">
      <BadgeButton
        ref={buttonRef}
        tone="outlined"
        target={compact ? "text" : "control"}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon name={unlocked ? "edit" : "file"} />
        <span>{label}</span>
      </BadgeButton>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={buttonRef}
        id={popoverId}
        title={t("provisioning.badge.managed")}
        align="start"
      >
        <div className="managed__body">
          <p className="managed__text">{t(KIND_TEXT[record.kind], { set: record.set })}</p>
          <code className="managed__path">{record.path}</code>
          <dl className="managed__facts">
            <div>
              <dt>{t("provisioning.fact.set")}</dt>
              <dd>{record.set}</dd>
            </div>
            <div>
              <dt>{t("provisioning.fact.applied")}</dt>
              <dd>{dateTime(record.appliedAt, dateLocale, timeZone)}</dd>
            </div>
            <div>
              <dt>{t("provisioning.fact.uid")}</dt>
              <dd>{record.uid}</dd>
            </div>
          </dl>
          {unlocked ? (
            <p className="managed__state">
              {t("provisioning.popover.unlocked", {
                date: dateTime(record.unlockedAt ?? 0, dateLocale, timeZone),
              })}
            </p>
          ) : record.drifted ? (
            <p className="managed__state">{t("provisioning.popover.drifted")}</p>
          ) : null}
          <div className="managed__actions">
            {!unlocked && access.has("provisioning:write") ? (
              <Button
                size="small"
                onClick={() => {
                  // The badge takes the focus first, so the dialog gives it back there.
                  close();
                  setUnlocking(true);
                }}
              >
                {t("provisioning.unlock.button")}
              </Button>
            ) : null}
            {access.orgId === current?.id && access.has("provisioning:read") ? (
              <Link
                to="/admin/org/provisioning"
                className={buttonClass({ variant: "ghost", size: "small" })}
              >
                {t("provisioning.popover.page")}
              </Link>
            ) : null}
          </div>
          <p className="managed__note">{t(OUTSIDE_TEXT[record.kind])}</p>
        </div>
      </Popover>
      {unlocking ? (
        <UnlockDialog record={record} name={name} onClose={() => setUnlocking(false)} />
      ) : null}
    </span>
  );
}

/**
 * Asks before an organization admin unlocks a managed resource (board frame 8): the change is
 * drift, and the next apply overwrites it. An `alertdialog`; focus starts on Cancel.
 */
export function UnlockDialog({
  record,
  name,
  onClose,
}: {
  record: Provisioned;
  name: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { orgId } = useAdminAccess();
  const queryClient = useQueryClient();
  const textId = useId();
  const unlock = useMutation({
    mutationFn: () => unlockResource(orgId ?? "", record.kind, record.uid),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [PROVISIONING_KEY] });
      showToast({ message: t("provisioning.unlock.done", { name }) });
      onClose();
    },
  });
  return (
    <Dialog
      alert
      title={t("provisioning.unlock.title", { name })}
      describedBy={textId}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-autofocus>
            {t("dashboards.dialog.cancel")}
          </Button>
          <Button variant="danger" disabled={unlock.isPending} onClick={() => unlock.mutate()}>
            {t("provisioning.unlock.confirm")}
          </Button>
        </>
      }
    >
      <div id={textId} className="managed-unlock">
        <p>
          {t("provisioning.unlock.from")} <code className="managed__path">{record.path}</code>
        </p>
        <ul className="managed-unlock__list">
          <li>{t("provisioning.unlock.drift")}</li>
          <li>{t("provisioning.unlock.overwrite")}</li>
          <li>{t("provisioning.unlock.keep")}</li>
        </ul>
      </div>
      {unlock.isError ? (
        <Notice tone="danger" icon={null} role="alert">
          {errorMessage(t, unlock.error)}
        </Notice>
      ) : null}
    </Dialog>
  );
}
