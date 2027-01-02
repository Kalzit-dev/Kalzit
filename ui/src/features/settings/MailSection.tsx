import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { meQuery } from "../../api/auth";
import { isApiError } from "../../api/client";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { ConfirmDialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Field, FieldError, Input } from "../../components/Field";
import { FieldRow, FormCard } from "../../components/FormCard";
import { Hint } from "../../components/Hint";
import { Notice } from "../../components/Notice";
import { Radio, RadioGroup } from "../../components/Radio";
import { type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { forgetsTyped } from "../../lib/forgetsTyped";
import { keepTyped } from "../../lib/keepTyped";
import { unsavedText, useLeaveGuard } from "../../shell/useLeaveGuard";
import { formatDateTime } from "../admin/components/format";
import { Notice as ToastNotice, useNotice } from "../admin/components/Notice";
import { LoadState } from "../admin/components/Section";
import { errorText } from "../admin/errors";
import type { Delivered } from "../admin/invitationsApi";
import { errorReason, reasonText } from "../datasources/reasons";
import {
  getMail,
  type MailField,
  type MailSecurity,
  type MailSettings,
  type MailView,
  mailKey,
  saveMail,
  sendTestMail,
} from "./mailApi";
import "./mail.css";
import "../admin/admin.css";

/**
 * Einstellungen > E-Mail (board docs/design/blueprint/Identity.dc.html, frame 6): the mail server
 * Kalzit sends invitations and password links with. The fields depend on each other, so they
 * apply with one explicit Save, which the server checks by connecting and signing in; a test
 * mail with the values in the form comes first, and Save waits for it (frame 6B). Without a mail
 * server the page says what that means (frame 6C). Values from kalzit.toml or the environment
 * are shown read-only with their source.
 */
export function MailSection() {
  const view = useQuery({ queryKey: mailKey, queryFn: getMail });
  if (view.data === undefined) {
    return <LoadState error={view.error} onRetry={() => void view.refetch()} />;
  }
  return <MailCards view={view.data} />;
}

interface Draft {
  host: string;
  /** As typed; empty takes the usual port of the encryption. */
  port: string;
  security: MailSecurity;
  username: string;
  /** Empty keeps the stored password (same server and user). */
  password: string;
  fromName: string;
  fromAddress: string;
  replyTo: string;
}

const EMPTY: MailSettings = {
  host: "",
  port: 587,
  security: "starttls",
  username: "",
  fromName: "Kalzit",
  fromAddress: "",
  replyTo: "",
};

/** The usual port of each encryption, which an empty port field takes. */
const DEFAULT_PORT: Record<MailSecurity, number> = { starttls: 587, tls: 465, none: 25 };

function toDraft(settings: MailSettings | null): Draft {
  const s = settings ?? EMPTY;
  return { ...s, port: s.port === 0 ? "" : String(s.port), password: "" };
}

function fromDraft(draft: Draft): MailSettings {
  const port = Number.parseInt(draft.port.trim(), 10);
  return {
    host: draft.host.trim(),
    port: Number.isFinite(port) && port > 0 && port < 65536 ? port : 0,
    security: draft.security,
    username: draft.username.trim(),
    fromName: draft.fromName.trim(),
    fromAddress: draft.fromAddress.trim(),
    replyTo: draft.replyTo.trim(),
  };
}

/** Empty is the usual port of the encryption. */
function isPort(text: string): boolean {
  const port = text.trim();
  return port === "" || (/^\d+$/.test(port) && Number(port) > 0 && Number(port) < 65536);
}

/** The fields whose values differ from the stored ones, in form order. */
const FIELDS: readonly (keyof MailSettings)[] = [
  "host",
  "port",
  "security",
  "username",
  "fromName",
  "fromAddress",
  "replyTo",
];

const FIELD_TEXT: Record<keyof MailSettings | "password", MessageKey> = {
  host: "settings.mail.host",
  port: "settings.mail.port",
  security: "settings.mail.security",
  username: "settings.mail.username",
  password: "settings.mail.password",
  fromName: "settings.mail.fromName",
  fromAddress: "settings.mail.fromAddress",
  replyTo: "settings.mail.replyTo",
};

interface Problem {
  field: MailField | undefined;
  text: string;
}

const ERROR_FIELDS: readonly MailField[] = [...FIELDS, "password", "to"];

function problemOf(t: Translate, error: unknown): Problem {
  const reason = errorReason(error);
  const text = (reason === undefined ? undefined : reasonText(t, reason)) ?? errorText(t, error);
  const field = isApiError(error) ? ERROR_FIELDS.find((f) => f === error.field) : undefined;
  return { field, text };
}

function MailCards({ view }: { view: MailView }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const me = useQuery(meQuery);
  const [version, setVersion] = useState(view.version);
  const [editing, setEditing] = useState(view.settings !== null);
  const [draft, setDraft] = useState(() => toDraft(view.settings));
  const [to, setTo] = useState(me.data?.email ?? "");
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The values the last test mail went out with, and what the server said. */
  const [tested, setTested] = useState<{ settings: string; delivered: Delivered } | null>(null);
  const [removing, setRemoving] = useState(false);
  /** What was typed beyond this outlives the next stored version: a save ended, or was refused. */
  const [base, setBase] = useState<Draft | null>(null);
  // Saved here or elsewhere: the form shows what is stored now.
  if (version !== view.version) {
    const next = toDraft(view.settings);
    const kept = base === null ? next : keepTyped(draft, base, next);
    setVersion(view.version);
    setDraft(kept);
    setEditing(view.settings !== null || JSON.stringify(kept) !== JSON.stringify(next));
    setTested(null);
    setBase(null);
    // A refused save says so above the new values, until the next change.
    if (base === null) {
      setProblem(null);
    }
  }
  const stored = toDraft(view.settings);
  const current = fromDraft(draft);
  const changed = FIELDS.filter(
    (field) => JSON.stringify(current[field]) !== JSON.stringify(fromDraft(stored)[field]),
  );
  const passwordChanged = draft.password !== "";
  const dirty = view.settings === null ? editing : changed.length > 0 || passwordChanged;
  // A form that was only opened loses nothing.
  const changes = view.editable ? changed.length + (passwordChanged ? 1 : 0) : 0;
  const leave = useLeaveGuard(changes > 0, unsavedText(t, changes));
  const key = JSON.stringify({ ...current, password: draft.password });
  const testedNow = tested !== null && tested.settings === key;
  const locked = !view.editable;
  const lockNoticeId = useId();
  const password = passwordChanged ? draft.password : undefined;

  const save = useMutation({
    mutationFn: (_sent: Draft) => saveMail(current, password, view.version),
    ...forgetsTyped,
    onSettled: () => {
      save.reset();
    },
    onSuccess: (saved, sent) => {
      setBase(sent);
      setProblem(null);
      queryClient.setQueryData(mailKey, saved);
      notice.show({ message: t("settings.mail.saved") });
    },
    onError: (error) => {
      if (isApiError(error, "version_conflict")) {
        setBase(stored);
        void queryClient.invalidateQueries({ queryKey: mailKey });
        setProblem({ field: undefined, text: t("settings.mail.conflict") });
        return;
      }
      setProblem(problemOf(t, error));
    },
  });
  const remove = useMutation({
    mutationFn: () => saveMail(null, undefined, view.version),
    onSuccess: (saved) => {
      setRemoving(false);
      queryClient.setQueryData(mailKey, saved);
      notice.show({ message: t("settings.mail.removed") });
    },
    onError: (error) => {
      if (isApiError(error, "version_conflict")) {
        // With the version the next try needs; what was typed in the form stays.
        setBase(stored);
        void queryClient.invalidateQueries({ queryKey: mailKey });
      }
    },
  });
  // The test names the values it ran with: a change while it runs is not what was tested.
  const test = useMutation({
    mutationFn: (_tested: string) =>
      sendTestMail(locked ? null : current, locked ? undefined : password, to.trim()),
    ...forgetsTyped,
    onSettled: () => {
      test.reset();
    },
    onMutate: () => {
      setTested(null);
      setProblem(null);
    },
    onSuccess: (delivered, settings) => setTested({ settings, delivered }),
    onError: (error) => setProblem(problemOf(t, error)),
  });
  const busy = save.isPending || test.isPending;

  function change(next: Partial<Draft>) {
    setDraft((now) => ({ ...now, ...next }));
    setProblem(null);
  }
  /** Runs it unless the port is none: what cannot be one is never replaced by the usual port. */
  function checked(run: () => void) {
    if (busy) return;
    if (!locked && !isPort(draft.port)) {
      setProblem({ field: "port", text: t("datasources.reason.mail.port_invalid") });
      return;
    }
    run();
  }
  const errorFor = (field: MailField) => (problem?.field === field ? problem.text : undefined);

  if (!editing) {
    return (
      <>
        <PublicUrlNotice view={view} />
        <Card padded>
          <EmptyState
            icon="mail"
            title={t("settings.mail.noneTitle")}
            action={{ label: t("settings.mail.setUp"), onClick: () => setEditing(true) }}
          >
            {t("settings.mail.noneText")}
          </EmptyState>
        </Card>
        <WhatIsSent />
      </>
    );
  }

  // A locked form's notice describes every control of it.
  const lockedBy = locked ? lockNoticeId : undefined;
  return (
    <>
      {leave.dialog}
      <ToastNotice notice={notice.notice} onDismiss={notice.clear} />
      <PublicUrlNotice view={view} />
      <FormCard
        title={t("settings.mail.title")}
        headerEnd={
          locked ? (
            <Badge tone="outlined">
              {t(
                view.source === "environment"
                  ? "settings.mail.fromEnvironment"
                  : "settings.mail.fromFile",
              )}
            </Badge>
          ) : null
        }
        onSubmit={() => {
          if (!locked && dirty && testedNow) {
            checked(() => save.mutate(draft));
          }
        }}
        result={
          problem === null && tested === null && (locked || !dirty) ? null : (
            <>
              {problem === null ? null : (
                <FieldError announce={false}>
                  {problem.field === undefined ? problem.text : t("settings.mail.checkField")}
                </FieldError>
              )}
              {tested === null ? null : (
                <TestResult delivered={tested.delivered} security={current.security} />
              )}
              {locked || !dirty ? null : (
                <Hint>
                  {changed.length === 0 && !passwordChanged
                    ? t("settings.mail.unsaved")
                    : t("settings.mail.changed", {
                        fields: [...changed, ...(passwordChanged ? ["password" as const] : [])]
                          .map((field) => t(FIELD_TEXT[field]))
                          .join(", "),
                      })}
                  {testedNow ? null : ` ${t("settings.mail.testFirst")}`}
                </Hint>
              )}
            </>
          )
        }
        actions={
          locked ? undefined : (
            <>
              {view.settings !== null && view.source === "database" ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    remove.reset();
                    setRemoving(true);
                  }}
                >
                  {t("settings.mail.remove")}
                </Button>
              ) : null}
              <Button
                disabled={!dirty}
                onClick={() => {
                  setDraft(toDraft(view.settings));
                  setEditing(view.settings !== null);
                  setProblem(null);
                  setTested(null);
                }}
              >
                {t("settings.mail.discard")}
              </Button>
              <Button
                variant="primary"
                type="submit"
                aria-disabled={busy || !dirty || !testedNow}
                disabled={!dirty}
              >
                {save.isPending ? t("settings.mail.saving") : t("settings.mail.save")}
              </Button>
            </>
          )
        }
      >
        {locked ? (
          <Notice icon="lock" id={lockNoticeId}>
            {t("settings.mail.locked")}
          </Notice>
        ) : null}
        <FieldRow layout="lead">
          <Field
            label={t("settings.mail.host")}
            hint={t("settings.mail.serverHint")}
            error={errorFor("host")}
          >
            <Input
              mono
              spellCheck={false}
              autoComplete="off"
              placeholder="smtp.example.com"
              disabled={locked}
              aria-describedby={lockedBy}
              value={draft.host}
              onChange={(event) => change({ host: event.currentTarget.value })}
            />
          </Field>
          <Field label={t("settings.mail.port")} error={errorFor("port")}>
            <Input
              mono
              inputMode="numeric"
              autoComplete="off"
              placeholder={String(DEFAULT_PORT[draft.security])}
              disabled={locked}
              aria-describedby={lockedBy}
              value={draft.port}
              onChange={(event) => change({ port: event.currentTarget.value })}
            />
          </Field>
        </FieldRow>
        <RadioGroup
          label={t("settings.mail.security")}
          layout="row"
          hint={t(
            draft.security === "tls"
              ? "settings.mail.tlsHint"
              : draft.security === "none"
                ? "settings.mail.noneHint"
                : "settings.mail.starttlsHint",
          )}
          error={errorFor("security")}
          value={draft.security}
          onChange={(security) => change({ security })}
        >
          <Radio
            value="starttls"
            label={t("settings.mail.starttlsName")}
            disabled={locked}
            aria-describedby={lockedBy}
          />
          <Radio
            value="tls"
            label={t("settings.mail.tlsName")}
            disabled={locked}
            aria-describedby={lockedBy}
          />
          <Radio
            value="none"
            label={t("settings.mail.unencrypted")}
            disabled={locked}
            aria-describedby={lockedBy}
          />
        </RadioGroup>
        {draft.security === "none" ? (
          <Notice tone="warning" role="status">
            {t("settings.mail.unencryptedWarning")}
            {current.username === "" ? null : ` ${t("settings.mail.unencryptedPasswordWarning")}`}
          </Notice>
        ) : null}
        <FieldRow>
          <Field
            label={t("settings.mail.username")}
            hint={t("settings.mail.usernameHint")}
            error={errorFor("username")}
          >
            <Input
              autoComplete="off"
              spellCheck={false}
              disabled={locked}
              aria-describedby={lockedBy}
              value={draft.username}
              onChange={(event) => change({ username: event.currentTarget.value })}
            />
          </Field>
          {locked ? null : (
            <Field
              label={t("settings.mail.password")}
              hint={t(
                view.hasPassword ? "settings.mail.passwordStored" : "settings.mail.passwordHint",
              )}
              error={errorFor("password")}
            >
              <Input
                type="password"
                autoComplete="new-password"
                placeholder={view.hasPassword ? "••••••••••••" : ""}
                value={draft.password}
                onChange={(event) => change({ password: event.currentTarget.value })}
              />
            </Field>
          )}
        </FieldRow>
        <FieldRow>
          <Field
            label={t("settings.mail.fromName")}
            hint={t("settings.mail.fromNameHint")}
            error={errorFor("fromName")}
          >
            <Input
              autoComplete="off"
              disabled={locked}
              aria-describedby={lockedBy}
              value={draft.fromName}
              onChange={(event) => change({ fromName: event.currentTarget.value })}
            />
          </Field>
          <Field
            label={t("settings.mail.fromAddress")}
            hint={t("settings.mail.fromAddressHint")}
            error={errorFor("fromAddress")}
          >
            <Input
              type="email"
              autoComplete="off"
              spellCheck={false}
              placeholder="kalzit@example.com"
              disabled={locked}
              aria-describedby={lockedBy}
              value={draft.fromAddress}
              onChange={(event) => change({ fromAddress: event.currentTarget.value })}
            />
          </Field>
        </FieldRow>
        <Field
          label={t("settings.mail.replyTo")}
          hint={t("settings.mail.replyToHint")}
          error={errorFor("replyTo")}
        >
          <Input
            type="email"
            autoComplete="off"
            spellCheck={false}
            disabled={locked}
            aria-describedby={lockedBy}
            value={draft.replyTo}
            onChange={(event) => change({ replyTo: event.currentTarget.value })}
          />
        </Field>
        {/* The test recipient stays editable in a locked form, so the lock notice does not describe it. */}
        <Field
          label={t("settings.mail.testTo")}
          hint={t("settings.mail.testHint")}
          error={errorFor("to")}
        >
          <FieldRow layout="lead">
            <Input
              type="email"
              autoComplete="email"
              spellCheck={false}
              value={to}
              onChange={(event) => {
                setTo(event.currentTarget.value);
                setProblem(null);
              }}
            />
            <Button aria-disabled={busy} onClick={() => checked(() => test.mutate(key))}>
              {test.isPending ? t("settings.mail.testing") : t("settings.mail.test")}
            </Button>
          </FieldRow>
        </Field>
      </FormCard>
      <WhatIsSent />
      <ConfirmDialog
        open={removing}
        title={t("settings.mail.removeTitle")}
        confirmLabel={t("settings.mail.removeConfirm")}
        busy={remove.isPending}
        error={
          remove.error === null
            ? null
            : isApiError(remove.error, "version_conflict")
              ? t("settings.mail.removeConflict")
              : errorText(t, remove.error)
        }
        onCancel={() => setRemoving(false)}
        onConfirm={() => remove.mutate()}
      >
        {t("settings.mail.removeText")}
      </ConfirmDialog>
    </>
  );
}

function PublicUrlNotice({ view }: { view: MailView }) {
  const { t } = useI18n();
  if (view.publicUrl !== null) {
    return null;
  }
  return <Notice icon="alert">{t("settings.mail.publicUrlMissing")}</Notice>;
}

function TestResult({ delivered, security }: { delivered: Delivered; security: MailSecurity }) {
  const { dateLocale, t, timeZone } = useI18n();
  const parts = [t("settings.mail.testReply", { reply: delivered.reply, ms: delivered.elapsedMs })];
  if (delivered.tls !== null) {
    parts.push(
      security === "starttls"
        ? t("settings.mail.testStarttls", { tls: delivered.tls })
        : t("settings.mail.testTls", { tls: delivered.tls }),
    );
  }
  if (delivered.certificateNotAfter !== null) {
    parts.push(
      t("settings.mail.testCertificate", {
        date: formatDateTime(delivered.certificateNotAfter, dateLocale, timeZone),
      }),
    );
  }
  return (
    <Notice tone="success">
      <b>{t("settings.mail.testPassed")}</b> {parts.join(" · ")}
    </Notice>
  );
}

/** What goes out by mail (frame 6, right column). */
function WhatIsSent() {
  const { t } = useI18n();
  const items: [MessageKey, MessageKey][] = [
    ["settings.mail.sends.invitations", "settings.mail.sends.invitationsNote"],
    ["settings.mail.sends.reset", "settings.mail.sends.resetNote"],
    ["settings.mail.sends.tests", "settings.mail.sends.testsNote"],
  ];
  return (
    <Card title={t("settings.mail.sends.title")}>
      <dl className="mail-sends">
        {items.map(([title, note]) => (
          <div key={title} className="mail-sends__item">
            <dt>{t(title)}</dt>
            <dd>{t(note)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
