import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { isApiError } from "../../api/client";
import { Button } from "../../components/Button";
import { Card, CardBody } from "../../components/Card";
import { Checkbox } from "../../components/Checkbox";
import { Field, FieldError, Input, Textarea } from "../../components/Field";
import { FormCard } from "../../components/FormCard";
import { Hint } from "../../components/Hint";
import { Notice } from "../../components/Notice";
import { Radio, RadioGroup } from "../../components/Radio";
import { type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { awaitsFirstAnswer } from "../../lib/firstAnswer";
import { keepTyped } from "../../lib/keepTyped";
import { unsavedText, useLeaveGuard } from "../../shell/useLeaveGuard";
import { formatDateTime } from "../admin/components/format";
import { useNotice } from "../admin/components/Notice";
import { LoadState } from "../admin/components/Section";
import { errorText } from "../admin/errors";
import { errorReason, reasonText } from "../datasources/reasons";
import {
  type AcmeChallenge,
  type AcmeChecked,
  type AcmeDirectory,
  type AcmeField,
  type AcmeProblem,
  type AcmeSettings,
  type AcmeView,
  acmeKey,
  getAcme,
  renewAcme,
  saveAcme,
  testAcme,
} from "./acmeApi";
import "./acme.css";

/**
 * Automatic certificates over ACME, below the network rows of "Network and HTTPS": the
 * certificate in use with its renewal, then the settings. They depend on each other (a directory
 * and its CA, names and a challenge the listeners can answer), so they apply with one explicit
 * Save after the server's check, which names the field of the first problem; "Test connection"
 * runs the same check without saving. `after` follows the cards once they are there, or the reason
 * they are not, so it never moves.
 */
export function AcmeSection({ after }: { after?: ReactNode }) {
  const view = useQuery({
    queryKey: acmeKey,
    queryFn: getAcme,
    // While an order runs, the status follows it.
    refetchInterval: (query) => (query.state.data?.status.phase === "working" ? 2000 : false),
  });
  if (view.data === undefined) {
    return (
      <>
        <LoadState error={view.error} onRetry={() => void view.refetch()} />
        {awaitsFirstAnswer(view) ? null : after}
      </>
    );
  }
  return (
    <>
      <AcmeCards view={view.data} />
      {after}
    </>
  );
}

interface Draft {
  enabled: boolean;
  directory: AcmeDirectory;
  directoryUrl: string;
  directoryCa: string;
  /** One name per line, as typed. */
  domains: string;
  email: string;
  challenge: AcmeChallenge;
  acceptTerms: boolean;
}

function toDraft(settings: AcmeSettings): Draft {
  return { ...settings, domains: settings.domains.join("\n") };
}

function fromDraft(draft: Draft): AcmeSettings {
  return {
    ...draft,
    domains: draft.domains
      .split(/[\s,]+/)
      .map((d) => d.trim())
      .filter((d) => d !== ""),
  };
}

/** How many fields differ. */
function changesOf(a: Draft, b: Draft): number {
  const [one, other] = [fromDraft(a), fromDraft(b)];
  return FIELDS.filter((field) => JSON.stringify(one[field]) !== JSON.stringify(other[field]))
    .length;
}

interface Problem {
  field: AcmeField | undefined;
  text: string;
}

const FIELDS: readonly AcmeField[] = [
  "enabled",
  "directory",
  "directoryUrl",
  "directoryCa",
  "domains",
  "email",
  "challenge",
  "acceptTerms",
];

function problemOf(t: Translate, error: unknown): Problem {
  const reason = errorReason(error);
  const text = (reason === undefined ? undefined : reasonText(t, reason)) ?? errorText(t, error);
  const field = isApiError(error) ? FIELDS.find((f) => f === error.field) : undefined;
  return { field, text };
}

function warningText(t: Translate, warning: AcmeProblem): string {
  return (
    reasonText(t, { reason: warning.reason, params: warning.params, fallback: warning.message }) ??
    warning.message
  );
}

function AcmeCards({ view }: { view: AcmeView }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const [version, setVersion] = useState(view.version);
  const [draft, setDraft] = useState(() => toDraft(view.settings));
  const [problem, setProblem] = useState<Problem | null>(null);
  const [checked, setChecked] = useState<AcmeChecked | null>(null);
  /** What was typed beyond this outlives the next stored version: a save ended, or was refused. */
  const [base, setBase] = useState<Draft | null>(null);
  // Saved here or elsewhere: the form shows what is stored now.
  if (version !== view.version) {
    const next = toDraft(view.settings);
    setVersion(view.version);
    setDraft(base === null ? next : keepTyped(draft, base, next));
    setBase(null);
    // A refused save says so above the new values.
    if (base === null) {
      setProblem(null);
    }
  }
  const changes = changesOf(draft, toDraft(view.settings));
  const dirty = changes > 0;
  const leave = useLeaveGuard(dirty, unsavedText(t, changes));

  const save = useMutation({
    mutationFn: (sent: Draft) => saveAcme(fromDraft(sent), view.version),
    onSuccess: (saved, sent) => {
      setBase(sent);
      queryClient.setQueryData(acmeKey, saved);
      setProblem(null);
      notice.show({ message: t("settings.acme.saved") });
    },
    onError: (error) => {
      if (isApiError(error, "version_conflict")) {
        // Another administrator saved meanwhile; their values fill the fields nobody changed here.
        setBase(toDraft(view.settings));
        void queryClient.invalidateQueries({ queryKey: acmeKey });
        setProblem({ field: undefined, text: t("settings.acme.conflict") });
        return;
      }
      setProblem(problemOf(t, error));
    },
  });
  const test = useMutation({
    mutationFn: () => testAcme(fromDraft(draft)),
    onMutate: () => {
      setChecked(null);
      setProblem(null);
    },
    onSuccess: setChecked,
    onError: (error) => setProblem(problemOf(t, error)),
  });
  const renew = useMutation({
    mutationFn: renewAcme,
    onSuccess: (next) => queryClient.setQueryData(acmeKey, next),
    onError: (error) => notice.showError(problemOf(t, error).text),
  });
  const busy = save.isPending || test.isPending;

  function change(next: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...next }));
    setChecked(null);
  }
  const errorFor = (field: AcmeField) => (problem?.field === field ? problem.text : undefined);
  const http = view.server.httpAddr ?? t("settings.acme.listenerOff");
  const https = view.server.httpsAddr ?? t("settings.acme.listenerOff");

  return (
    <>
      {leave.dialog}
      <StatusCard view={view} onRenew={() => renew.mutate()} renewing={renew.isPending} />
      <FormCard
        title={t("settings.acme.title")}
        onSubmit={() => {
          if (!busy) {
            save.mutate(draft);
          }
        }}
        result={
          problem !== null && problem.field === undefined ? (
            <>
              <FieldError announce={false}>{problem.text}</FieldError>
              {checked === null ? null : <Checked checked={checked} />}
            </>
          ) : checked !== null ? (
            <Checked checked={checked} />
          ) : dirty && problem === null ? (
            <Hint>{t("settings.acme.unsaved")}</Hint>
          ) : null
        }
        actions={
          <>
            <Button
              aria-disabled={busy}
              onClick={() => {
                if (!busy) {
                  test.mutate();
                }
              }}
            >
              {test.isPending ? t("settings.acme.testing") : t("settings.acme.test")}
            </Button>
            <Button
              variant="primary"
              type="submit"
              aria-disabled={busy || !dirty}
              disabled={!dirty}
            >
              {save.isPending ? t("settings.acme.saving") : t("settings.acme.save")}
            </Button>
          </>
        }
      >
        {view.server.certificateFiles ? (
          <Hint>{t("settings.acme.certificateFiles")}</Hint>
        ) : view.server.httpsAddr === null ? (
          <Hint>{t("settings.acme.httpsOff")}</Hint>
        ) : null}
        <Checkbox
          label={t("settings.acme.enabled.label")}
          description={t("settings.acme.enabled.description")}
          error={errorFor("enabled")}
          announceError
          checked={draft.enabled}
          onChange={(event) => change({ enabled: event.currentTarget.checked })}
        />
        <RadioGroup
          label={t("settings.acme.directory.label")}
          layout="row"
          hint={t(DIRECTORY_HINT[draft.directory])}
          error={errorFor("directory")}
          value={draft.directory}
          onChange={(directory) => change({ directory })}
        >
          {DIRECTORIES.map((directory) => (
            <Radio key={directory} value={directory} label={t(DIRECTORY_LABEL[directory])} />
          ))}
        </RadioGroup>
        {draft.directory === "custom" ? (
          <>
            <Field
              label={t("settings.acme.directoryUrl.label")}
              hint={t("settings.acme.directoryUrl.description")}
              error={errorFor("directoryUrl")}
              announceError
            >
              <Input
                mono
                type="url"
                inputMode="url"
                spellCheck={false}
                autoComplete="off"
                placeholder="https://ca.example.com/acme/directory"
                value={draft.directoryUrl}
                onChange={(event) => change({ directoryUrl: event.currentTarget.value })}
              />
            </Field>
            <Field
              label={t("settings.acme.directoryCa.label")}
              hint={t("settings.acme.directoryCa.description")}
              error={errorFor("directoryCa")}
              announceError
            >
              <Textarea
                mono
                rows={4}
                spellCheck={false}
                placeholder="-----BEGIN CERTIFICATE-----"
                value={draft.directoryCa}
                onChange={(event) => change({ directoryCa: event.currentTarget.value })}
              />
            </Field>
          </>
        ) : null}
        <Field
          label={t("settings.acme.domains.label")}
          hint={t("settings.acme.domains.description")}
          error={errorFor("domains")}
          announceError
        >
          <Textarea
            mono
            rows={3}
            spellCheck={false}
            placeholder="kalzit.example.com"
            value={draft.domains}
            onChange={(event) => change({ domains: event.currentTarget.value })}
          />
        </Field>
        <Field
          label={t("settings.acme.email.label")}
          hint={t("settings.acme.email.description")}
          error={errorFor("email")}
          announceError
        >
          <Input
            type="email"
            autoComplete="email"
            placeholder="ops@example.com"
            value={draft.email}
            onChange={(event) => change({ email: event.currentTarget.value })}
          />
        </Field>
        <RadioGroup
          label={t("settings.acme.challenge.label")}
          layout="row"
          hint={
            draft.challenge === "http-01"
              ? t("settings.acme.challenge.http", { address: http })
              : t("settings.acme.challenge.alpn", { address: https })
          }
          error={errorFor("challenge")}
          value={draft.challenge}
          onChange={(challenge) => change({ challenge })}
        >
          <Radio value="http-01" label={t("settings.acme.challenge.httpName")} />
          <Radio value="tls-alpn-01" label={t("settings.acme.challenge.alpnName")} />
        </RadioGroup>
        <Checkbox
          label={t("settings.acme.terms.label")}
          description={t("settings.acme.terms.description")}
          error={errorFor("acceptTerms")}
          announceError
          checked={draft.acceptTerms}
          onChange={(event) => change({ acceptTerms: event.currentTarget.checked })}
        />
        {checked?.termsOfService ? (
          <Hint>
            <a href={checked.termsOfService} target="_blank" rel="noreferrer noopener">
              {t("settings.acme.terms.read")}
            </a>
          </Hint>
        ) : null}
      </FormCard>
    </>
  );
}

const DIRECTORIES = ["letsencrypt", "letsencrypt_staging", "custom"] as const;

const DIRECTORY_LABEL: Record<AcmeDirectory, MessageKey> = {
  letsencrypt: "settings.acme.directory.letsencrypt",
  letsencrypt_staging: "settings.acme.directory.staging",
  custom: "settings.acme.directory.custom",
};

const DIRECTORY_HINT: Record<AcmeDirectory, MessageKey> = {
  letsencrypt: "settings.acme.directory.letsencryptHint",
  letsencrypt_staging: "settings.acme.directory.stagingHint",
  custom: "settings.acme.directory.customHint",
};

/** What the check said: the green line, then what to heed. */
function Checked({ checked }: { checked: AcmeChecked }) {
  const { t } = useI18n();
  return (
    <>
      <Notice tone="success">{t("settings.acme.testPassed")}</Notice>
      {checked.warnings.map((warning) => (
        <Notice key={warning.reason} tone="warning">
          {warningText(t, warning)}
        </Notice>
      ))}
    </>
  );
}

const PHASE_TEXT: Record<AcmeView["status"]["phase"], MessageKey> = {
  off: "settings.acme.phase.off",
  waiting: "settings.acme.phase.waiting",
  working: "settings.acme.phase.working",
  valid: "settings.acme.phase.valid",
  failed: "settings.acme.phase.failed",
};

function StatusCard({
  view,
  onRenew,
  renewing,
}: {
  view: AcmeView;
  onRenew: () => void;
  renewing: boolean;
}) {
  const { dateLocale, t, timeZone } = useI18n();
  const when = (ms: number) => formatDateTime(ms, dateLocale, timeZone);
  const { status } = view;
  const certificate = status.certificate;
  const error = status.lastError;
  return (
    <Card
      title={t("settings.acme.status.title")}
      headerEnd={
        view.settings.enabled ? (
          <Button
            icon="refresh"
            aria-disabled={renewing || status.phase === "working"}
            onClick={() => {
              if (!renewing && status.phase !== "working") {
                onRenew();
              }
            }}
          >
            {t("settings.acme.renew")}
          </Button>
        ) : null
      }
    >
      <CardBody>
        <div className="acme-status">
          <p className={`acme-phase acme-phase--${status.phase}`}>{t(PHASE_TEXT[status.phase])}</p>
          {certificate === null ? (
            <Hint>{t("settings.acme.status.none")}</Hint>
          ) : (
            <dl className="acme-facts">
              <dt>{t("settings.acme.status.names")}</dt>
              <dd className="acme-facts__code">{certificate.domains.join(", ")}</dd>
              <dt>{t("settings.acme.status.issuer")}</dt>
              <dd>{certificate.issuer}</dd>
              <dt>{t("settings.acme.status.validUntil")}</dt>
              <dd>{when(certificate.notAfter)}</dd>
              <dt>{t("settings.acme.status.renewFrom")}</dt>
              <dd>{when(certificate.renewAt)}</dd>
            </dl>
          )}
          {status.storeError === null ? null : (
            <FieldError announce={false}>
              {t("settings.acme.status.storeError", { reason: warningText(t, status.storeError) })}
            </FieldError>
          )}
          {error === null ? null : (
            <FieldError announce={false}>
              {t("settings.acme.status.lastError", {
                when: when(error.at),
                reason: warningText(t, error),
              })}
              {status.nextAttemptAt === null
                ? null
                : ` ${t("settings.acme.status.nextAttempt", { when: when(status.nextAttemptAt) })}`}
            </FieldError>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
