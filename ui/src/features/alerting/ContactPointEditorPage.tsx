import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useId, useState } from "react";
import { isApiError } from "../../api/client";
import type { CertificateOffer } from "../../api/generated/shapes";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Checkbox } from "../../components/Checkbox";
import { ConfirmDialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Field, FieldHint, Input, Textarea } from "../../components/Field";
import { FormAlert } from "../../components/FormAlert";
import { Hint } from "../../components/Hint";
import { LazyPiece } from "../../components/LazyPiece";
import { Notice } from "../../components/Notice";
import { Page } from "../../components/Page";
import { SaveBar } from "../../components/SaveBar";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Select } from "../../components/Select";
import { Skeleton } from "../../components/Skeleton";
import { Tag } from "../../components/Tag";
import { type Translate, useI18n } from "../../i18n/i18n";
import { keepTyped, sameValue } from "../../lib/keepTyped";
import { pageFailure } from "../../lib/loadFailure";
import { showToast } from "../../lib/toasts";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { useStoredForm } from "../../lib/useStoredForm";
import { useCurrentOrg } from "../../org/useOrg";
import { unsavedText, useLeaveGuard } from "../../shell/useLeaveGuard";
import { TrustCertificateDialog, TrustedCertificateRow } from "../datasources/TrustCertificate";
import {
  ALERTING_KEY,
  CONTACT_KINDS,
  type ContactKind,
  type ContactPoint,
  type ContactPointInput,
  contactPointsQuery,
  createContactPoint,
  type JiraContactSettings,
  parseContactPoint,
  rotateSecret,
  type TestResult,
  testContactPointForm,
  updateContactPoint,
} from "./api";
import { ContactNetworkField } from "./ContactNetworkField";
import {
  JIRA_FORM,
  MAX_RECIPIENTS,
  SecretDialog,
  testErrorText,
  testText,
  tlsReason,
  trustOffer,
  urlReason,
  usedByText,
} from "./contactParts";
import { GroupedMessage, sampleGroup } from "./GroupedMessage";
import { cleanJiraSettings, newJiraSettings } from "./jiraSettings";
import { chatUrlText, contactSummary } from "./RuleEditorPage";
import { alertingErrorText } from "./reasons";
import type { NewContactPointSearch } from "./routes";
import {
  AlertingForbidden,
  AlertingLoadFailed,
  CodeSample,
  useAlerting,
  useAlertTime,
} from "./shared";
import "./alerting.css";
import "./contactEditor.css";

/** What the form holds; compared with what it started from to name the changes. */
interface Draft {
  kind: ContactKind;
  name: string;
  language: "de" | "en";
  recipients: string;
  url: string;
  /** Slack and Teams: a new URL is typed; otherwise the stored one stays. */
  replacing: boolean;
  tlsSkipVerify: boolean;
  networkProfile: string;
  tlsPin: string;
  jira: JiraContactSettings;
  token: string;
}

type Part =
  | "kind"
  | "name"
  | "recipients"
  | "url"
  | "network"
  | "tls"
  | "jira"
  | "token"
  | "language";

const PART_LABELS: Record<Part, Parameters<Translate>[0]> = {
  kind: "alerting.contact.column.kind",
  name: "alerting.editor.name",
  recipients: "alerting.contactPage.part.recipients",
  url: "alerting.contact.url",
  network: "alerting.contact.network",
  tls: "alerting.contactPage.part.certificate",
  jira: "alerting.contact.kind.jira",
  token: "alerting.contactPage.part.token",
  language: "alerting.contact.language",
};

function draftOf(point: ContactPoint | null, kind: ContactKind): Draft {
  return {
    kind: point?.kind ?? kind,
    name: point?.name ?? "",
    language: point?.language ?? "de",
    recipients: (point?.recipients ?? []).join("\n"),
    url: point?.url ?? "",
    replacing: point === null,
    tlsSkipVerify: point?.tlsSkipVerify === true,
    networkProfile: point?.networkProfile ?? "",
    tlsPin: point?.tlsPinSha256 ?? "",
    jira: point?.jira ?? newJiraSettings(point?.language ?? "de"),
    token: "",
  };
}

/** What was typed while the form was saved: a new URL also keeps its field open. */
function keepDraft(current: Draft, sent: Draft, stored: Draft): Draft {
  const next = keepTyped(current, sent, stored);
  return current.url === sent.url ? next : { ...next, replacing: current.replacing };
}

/** Whether the form replaces a secret the server keeps to itself: a Jira token, a chat address. */
function replacesSecret(draft: Draft): boolean {
  if (draft.kind === "jira") return draft.token !== "";
  return (draft.kind === "slack" || draft.kind === "teams") && draft.replacing;
}

function recipientList(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
}

/** The parts of the form that differ from where it started, in the form's order. */
export function changedParts(initial: Draft, draft: Draft): Part[] {
  const parts: Part[] = [];
  if (initial.kind !== draft.kind) parts.push("kind");
  if (initial.name !== draft.name) parts.push("name");
  if (
    draft.kind === "mail" &&
    recipientList(initial.recipients).join() !== recipientList(draft.recipients).join()
  ) {
    parts.push("recipients");
  }
  if (
    draft.kind !== "mail" &&
    draft.kind !== "jira" &&
    (initial.url !== draft.url || initial.replacing !== draft.replacing)
  ) {
    parts.push("url");
  }
  if (draft.kind === "jira" && JSON.stringify(initial.jira) !== JSON.stringify(draft.jira)) {
    parts.push("jira");
  }
  if (draft.kind === "jira" && draft.token !== "") parts.push("token");
  if (draft.kind !== "mail" && initial.networkProfile !== draft.networkProfile) {
    parts.push("network");
  }
  if (
    draft.kind !== "mail" &&
    (initial.tlsSkipVerify !== draft.tlsSkipVerify || initial.tlsPin !== draft.tlsPin)
  ) {
    parts.push("tls");
  }
  if (initial.language !== draft.language) parts.push("language");
  return parts;
}

/** What a save or a test sends: the kind's own fields, the stored secrets where none is typed. */
function inputOf(draft: Draft): ContactPointInput {
  const base = { name: draft.name.trim(), kind: draft.kind, language: draft.language };
  if (draft.kind === "mail") return { ...base, recipients: recipientList(draft.recipients) };
  const network = {
    tlsSkipVerify: draft.tlsSkipVerify,
    networkProfile: draft.networkProfile,
    // Sent with every save but mail's: left out, the server would drop a trusted certificate.
    tlsPinSha256: draft.tlsPin === "" ? null : draft.tlsPin,
  };
  if (draft.kind === "jira") {
    return {
      ...base,
      ...network,
      jira: cleanJiraSettings(draft.jira),
      ...(draft.token.trim() === "" ? {} : { token: draft.token.trim() }),
    };
  }
  const chat = draft.kind === "slack" || draft.kind === "teams";
  return chat && !draft.replacing
    ? { ...base, ...network }
    : { ...base, ...network, url: draft.url.trim() };
}

type Problem = { field: "name" | "recipients" | "url" | "tls" | "form"; text: string };

/** The first mistake the form can tell before it asks the server, at its field. */
function checkDraft(t: Translate, draft: Draft, isNew: boolean): Problem | null {
  if (draft.name.trim() === "") return { field: "name", text: t("alerting.contact.nameRequired") };
  const recipients = recipientList(draft.recipients);
  if (draft.kind === "mail" && (recipients.length === 0 || recipients.length > MAX_RECIPIENTS)) {
    return {
      field: "recipients",
      text: t("alerting.reason.alerts.recipients_invalid", { max: MAX_RECIPIENTS }),
    };
  }
  if (draft.kind === "webhook" && !/^https?:\/\//i.test(draft.url.trim())) {
    return { field: "url", text: t("alerting.reason.alerts.webhook_url_invalid") };
  }
  const chat = draft.kind === "slack" || draft.kind === "teams";
  if (chat && draft.replacing && !/^https:\/\/[^/\s]+/i.test(draft.url.trim())) {
    return { field: "url", text: t("alerting.reason.alerts.chat_url_invalid") };
  }
  if (draft.kind === "jira") {
    const clean = cleanJiraSettings(draft.jira);
    const missing =
      !/^https?:\/\//i.test(clean.url) ||
      clean.project === "" ||
      clean.issueType === "" ||
      clean.summary === "" ||
      (clean.deployment === "cloud" && (clean.email ?? "") === "") ||
      (isNew && draft.token.trim() === "");
    if (missing) return { field: "form", text: t("alerting.jira.incomplete") };
  }
  return null;
}

/** Where a server's refusal belongs. */
function problemOf(t: Translate, error: unknown): Problem {
  const text = alertingErrorText(t, error);
  if (tlsReason(error)) return { field: "tls", text };
  if (urlReason(error)) return { field: "url", text };
  return { field: "form", text };
}

/** "/alerting/contact-points/new" with the alerting switch on (route table 19, D13). */
export function NewContactPointPage() {
  const search = useSearch({ from: "/_app/alerting/contact-points/new" }) as NewContactPointSearch;
  const { t } = useI18n();
  const { permissions, status } = useAlerting();
  const mailConfigured = status?.mailConfigured ?? true;
  if (permissions.loaded && !permissions.has("alerts:read")) {
    return (
      <Page title={t("alerting.tab.contactPoints")}>
        <ContactCrumbs name={null} />
        <AlertingForbidden />
      </Page>
    );
  }
  return (
    <ContactPointFrame point={null} kind={search.kind ?? (mailConfigured ? "mail" : "webhook")} />
  );
}

/** "/alerting/contact-points/$contactPointId" with the alerting switch on (route table 19, D13). */
export function ContactPointPage() {
  const { contactPointId } = useParams({ from: "/_app/alerting/contact-points/$contactPointId" });
  const { t } = useI18n();
  const { orgId, permissions } = useAlerting();
  const points = useQuery({
    ...contactPointsQuery(orgId),
    enabled: orgId !== "" && permissions.has("alerts:read"),
    // A form starts from what is stored now, not from a list read a moment ago.
    refetchOnMount: "always",
  });
  const point = points.data?.find((each) => each.id === contactPointId);
  if (permissions.loaded && !permissions.has("alerts:read")) {
    return (
      <Page title={t("alerting.tab.contactPoints")}>
        <ContactCrumbs name={null} />
        <AlertingForbidden />
      </Page>
    );
  }
  // What was read once stays when reading it again fails: someone is typing in it.
  const failure = pageFailure(points);
  if (failure !== null) {
    return (
      <Page title={t("alerting.tab.contactPoints")}>
        <ContactCrumbs name={null} />
        <AlertingLoadFailed
          title={t("alerting.contactPage.loadFailed")}
          error={failure.error}
          onRetry={failure.retry}
        />
      </Page>
    );
  }
  if (points.isPending) {
    return (
      <Page title={t("alerting.tab.contactPoints")}>
        <ContactCrumbs name={null} />
        <div aria-busy="true">
          <Skeleton lines={5} />
        </div>
      </Page>
    );
  }
  if (point === undefined) {
    return (
      <Page title={t("alerting.tab.contactPoints")}>
        <ContactCrumbs name={null} />
        <EmptyState
          icon="alert"
          title={t("alerting.contactPage.gone")}
          action={{
            label: t("alerting.contactPage.toList"),
            link: (look) => <Link to="/alerting/contact-points" {...look} />,
          }}
        >
          {t("alerting.contactPage.goneText")}
        </EmptyState>
      </Page>
    );
  }
  return <ContactPointFrame key={point.id} point={point} kind={point.kind} />;
}

function ContactCrumbs({ name }: { name: string | null }) {
  const { t } = useI18n();
  return (
    <Breadcrumbs
      crumbs={[
        { label: t("alerting.title"), link: { to: "/alerting" } },
        { label: t("alerting.tab.contactPoints"), link: { to: "/alerting/contact-points" } },
        ...(name === null ? [] : [{ label: name }]),
      ]}
    />
  );
}

/**
 * A contact point on its own page (board Redesign089, frame 15, D13 and D14): one column of
 * 44rem, the kind as five choices (fixed once saved), the kind's fields, then the test, which
 * sends what the form holds, also before it is saved. One bar to save at the lower edge with
 * the mistake at its field; leaving with changes asks first. Without `alerts:contacts` the same
 * page shows what the list shows, without the bar.
 */
function ContactPointFrame({
  point: read,
  kind,
}: {
  point: ContactPoint | null;
  kind: ContactKind;
}) {
  const { t, language: uiLanguage } = useI18n();
  const ids = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const org = useCurrentOrg();
  const time = useAlertTime();
  const { orgId, canContacts, permissions, status } = useAlerting();
  const mailConfigured = status?.mailConfigured ?? true;
  const [problem, setProblem] = useState<Problem | null>(null);
  // The Jira form keeps what is typed for its labels itself: another version starts it anew.
  const [taken, setTaken] = useState(0);
  const form = useStoredForm<ContactPoint, Draft>({
    read: read ?? undefined,
    first: draftOf(read, kind),
    fieldsOf: (stored) => draftOf(stored, stored.kind),
    changed: (from, to) => changedParts(from, to).length > 0,
    unseen: replacesSecret,
    onTake: () => {
      setProblem(null);
      setTaken((count) => count + 1);
    },
    keep: keepDraft,
  });
  const { stored, initial, draft, setDraft, conflict } = form;
  // One made here while something more was typed: this page goes on as its page.
  const made = read === null ? stored?.id : undefined;
  const points = useQuery({ ...contactPointsQuery(orgId), enabled: made !== undefined });
  const latest = read ?? points.data?.find((each) => each.id === made);
  const point = latest ?? stored ?? null;
  const title = point?.name ?? t("alerting.contact.newTitle");
  useDocumentTitle(point === null ? "alerting.contact.newTitle" : "alerting.tab.contactPoints");
  const [tested, setTested] = useState<{ result: TestResult | null; text: string } | null>(null);
  const [offer, setOffer] = useState<CertificateOffer | null>(null);
  const [trusting, setTrusting] = useState(false);
  const [confirmTest, setConfirmTest] = useState(false);
  const [secret, setSecret] = useState<{ name: string; secret: string; openAfter?: string } | null>(
    null,
  );
  const changes = changedParts(initial, draft);
  const leave = useLeaveGuard(canContacts && changes.length > 0, unsavedText(t, changes.length));
  const chat = draft.kind === "slack" || draft.kind === "teams";
  const set = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setProblem(null);
  };

  const save = useMutation({
    gcTime: 0,
    mutationFn: async ({ sent, over }: { sent: Draft; over: number }) => {
      const input = inputOf(sent);
      if (point === null) return createContactPoint(orgId, input);
      return {
        point: await updateContactPoint(orgId, point.id, { ...input, version: over }),
        secret: null,
      };
    },
    onSuccess: async (answer, { sent }) => {
      // Made here with nothing typed since: on to its page, no change is lost on the way.
      // Otherwise the form stays, from now on as that contact point's.
      const goesOn = read === null && sameValue(sent, draft);
      if (!goesOn) form.onSaved(answer.point, sent);
      showToast({ message: t("alerting.contact.saved", { name: answer.point.name }) });
      if (answer.secret !== null) {
        setSecret({
          name: answer.point.name,
          secret: answer.secret,
          ...(goesOn ? { openAfter: answer.point.id } : {}),
        });
      }
      if (goesOn) {
        leave.release();
        if (answer.secret === null) {
          void navigate({
            to: "/alerting/contact-points/$contactPointId",
            params: { contactPointId: answer.point.id },
            replace: true,
          });
        }
      }
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
    },
    onError: (error) => {
      const newer = isApiError(error, "version_conflict") ? parseContactPoint(error.current) : null;
      if (newer === null) setProblem(problemOf(t, error));
      else form.setConflict(newer);
    },
  });
  // A test sends what the form holds, saved or not (D14); a secret left empty is the stored one.
  const test = useMutation({
    gcTime: 0,
    mutationFn: () => testContactPointForm(orgId, inputOf(draft), point?.id),
    onMutate: () => setOffer(null),
    onSuccess: (result) => {
      setTested({ result, text: testText(t, result, draft.name.trim()) });
      setOffer(trustOffer(result, draft.tlsSkipVerify, draft.tlsPin));
    },
    onError: (error) => {
      if (tlsReason(error) || urlReason(error)) setProblem(problemOf(t, error));
      setTested({ result: null, text: testErrorText(t, error) });
    },
  });
  const rotate = useMutation({
    gcTime: 0,
    mutationFn: (stored: ContactPoint) => rotateSecret(orgId, stored.id),
    onSuccess: async (answer, stored) => {
      setSecret({ name: stored.name, secret: answer.secret });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId, "contact-points"] });
    },
    onError: (error) => showToast({ message: alertingErrorText(t, error), error: true }),
  });

  // Renewing the secret raises the version, and someone else may have saved: what is read again
  // comes in here, never over what is typed. Not while a save runs, whose own version it may be.
  if (!save.isPending && !rotate.isPending) form.follow(latest);

  /** Sends the test; the form lets go of what was sent once it is done. */
  function sendTest() {
    test.mutate(undefined, { onSettled: () => test.reset() });
  }

  function runTest() {
    if (test.isPending) return;
    const found = checkDraft(t, draft, point === null);
    if (found !== null) {
      setProblem(found);
      return;
    }
    if (draft.kind === "jira") setConfirmTest(true);
    else sendTest();
  }

  /** Saves over version `over`: the one the form was started from, or a conflict's. */
  function submit(over: number) {
    if (save.isPending || rotate.isPending) return;
    const found = checkDraft(t, draft, point === null);
    if (found !== null) {
      setProblem(found);
      if (found.field !== "form") document.getElementById(`${ids}-${found.field}`)?.focus();
      return;
    }
    setProblem(null);
    save.mutate({ sent: draft, over }, { onSettled: () => save.reset() });
  }

  const errorAt = (field: Problem["field"]) =>
    problem !== null && problem.field === field ? problem.text : undefined;

  if (!canContacts) {
    if (point === null) {
      return (
        <Page title={title}>
          <ContactCrumbs name={null} />
          <EmptyState icon="lock" title={t("alerting.contactPage.newForbidden")}>
            {t("alerting.contact.readOnly")}
          </EmptyState>
        </Page>
      );
    }
    return (
      <Page title={title} lead={t("alerting.contactPage.leadView", { used: usedByText(t, point) })}>
        <ContactCrumbs name={point.name} />
        <div className="contact-editor">
          <Notice role="status">{t("alerting.contactPage.readOnly")}</Notice>
          <Card padded>
            <dl className="contact-editor__facts">
              <dt>{t("alerting.contact.column.kind")}</dt>
              <dd>{t(`alerting.contact.kind.${point.kind}`)}</dd>
              <dt>{t("alerting.contactPage.target")}</dt>
              <dd>{contactSummary(t, point)}</dd>
              <dt>{t("alerting.contactPage.usedBy")}</dt>
              <dd>{usedByText(t, point)}</dd>
            </dl>
          </Card>
          {permissions.has("alerts:read") ? <Hint>{t("alerting.contact.footer")}</Hint> : null}
        </div>
      </Page>
    );
  }

  return (
    <Page
      title={title}
      lead={
        point === null
          ? t("alerting.contactPage.lead")
          : t("alerting.contactPage.leadEdit", { used: usedByText(t, point) })
      }
    >
      <ContactCrumbs name={point?.name ?? t("alerting.contact.newTitle")} />
      <div className="contact-editor">
        {conflict === null ? null : (
          <Notice
            tone="danger"
            role="alert"
            actions={
              <>
                <Button
                  size="small"
                  onClick={() => {
                    form.startOver(conflict);
                    save.reset();
                  }}
                >
                  {t("alerting.editor.conflictLoad")}
                </Button>
                <Button
                  variant="danger"
                  size="small"
                  loading={save.isPending}
                  onClick={() => submit(conflict.version)}
                >
                  {t("alerting.editor.conflictOverwrite")}
                </Button>
              </>
            }
          >
            {t("alerting.contactPage.conflict")}
          </Notice>
        )}
        <Card padded>
          <div className="contact-editor__fields">
            <Field
              readOnlyValue
              label={t("alerting.contact.column.kind")}
              hint={point === null ? undefined : t("alerting.contactPage.kindFixed")}
            >
              {/* A saved point's kind is fixed: plain text at every width, not choices that look
                  clickable (a segmented control on wide screens, a select on phones). */}
              {point === null ? (
                <div>
                  <SegmentedControl
                    label={t("alerting.contact.column.kind")}
                    value={draft.kind}
                    options={CONTACT_KINDS.map((value) => ({
                      value,
                      label: t(`alerting.contact.kind.${value}`),
                    }))}
                    onChange={(value) => {
                      set({ kind: value as ContactKind });
                      setTested(null);
                      setOffer(null);
                    }}
                  />
                </div>
              ) : (
                <span>{t(`alerting.contact.kind.${draft.kind}`)}</span>
              )}
            </Field>
            {draft.kind === "mail" && !mailConfigured ? (
              <Notice
                tone="warning"
                actions={
                  <Link to="/admin/server/$section" params={{ section: "email" }}>
                    {t("alerting.contact.toMail")}
                  </Link>
                }
              >
                {t("alerting.contact.noMail")}
              </Notice>
            ) : null}
            <Field id={`${ids}-name`} label={t("alerting.editor.name")} error={errorAt("name")}>
              <Input value={draft.name} onChange={(event) => set({ name: event.target.value })} />
            </Field>
            {draft.kind === "mail" ? (
              <Field
                id={`${ids}-recipients`}
                label={t("alerting.contact.recipients", { max: MAX_RECIPIENTS })}
                hint={t("alerting.contact.recipientsHint")}
                error={errorAt("recipients")}
              >
                <Textarea
                  mono
                  rows={4}
                  value={draft.recipients}
                  disabled={!mailConfigured}
                  spellCheck={false}
                  onChange={(event) => set({ recipients: event.target.value })}
                />
              </Field>
            ) : draft.kind === "jira" ? (
              <LazyPiece
                key={taken}
                source={JIRA_FORM}
                props={{
                  orgId,
                  pointId: point?.id ?? null,
                  value: draft.jira,
                  onChange: (jira) => set({ jira }),
                  token: draft.token,
                  onToken: (token) => set({ token }),
                  tokenStored: point !== null && point.kind === "jira",
                  tlsSkipVerify: draft.tlsSkipVerify,
                  tlsChanged:
                    point !== null &&
                    point.kind === "jira" &&
                    (point.tlsSkipVerify === true) !== draft.tlsSkipVerify,
                  networkProfile: draft.networkProfile,
                  tlsPinSha256: draft.tlsPin,
                }}
              />
            ) : chat ? (
              <Field
                id={`${ids}-url`}
                label={t("alerting.contact.url")}
                hint={t("alerting.contact.chatSecretHint")}
                error={errorAt("url")}
              >
                <FieldHint>
                  {t(
                    draft.kind === "slack"
                      ? "alerting.contact.slackHint"
                      : "alerting.contact.teamsHint",
                  )}
                </FieldHint>
                {draft.replacing ? (
                  <Input
                    mono
                    type="url"
                    value={draft.url}
                    placeholder="https://"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => set({ url: event.target.value })}
                  />
                ) : (
                  <span className="contact-editor__row">
                    <Tag mono translate="no">
                      {chatUrlText(point)}
                    </Tag>
                    <Button size="small" onClick={() => set({ url: "", replacing: true })}>
                      {t("alerting.contact.replace")}
                    </Button>
                  </span>
                )}
              </Field>
            ) : (
              <Field
                id={`${ids}-url`}
                label={t("alerting.contact.url")}
                hint={t("alerting.contact.urlHint")}
                error={errorAt("url")}
              >
                <Input
                  mono
                  type="url"
                  value={draft.url}
                  placeholder="https://"
                  spellCheck={false}
                  onChange={(event) => set({ url: event.target.value })}
                />
                {draft.url.trim().toLowerCase().startsWith("http://") ? (
                  <FieldHint>{t("alerting.contact.insecure")}</FieldHint>
                ) : null}
              </Field>
            )}
            {draft.kind === "mail" ? null : (
              <ContactNetworkField
                orgId={orgId}
                value={draft.networkProfile}
                onChange={(networkProfile) => set({ networkProfile })}
              />
            )}
            {draft.kind === "webhook" ? (
              point === null || point.kind !== "webhook" ? (
                <Hint>{t("alerting.contact.secretAfterSave")}</Hint>
              ) : (
                <Field
                  readOnlyValue
                  label={t("alerting.contact.secret")}
                  hint={t("alerting.contact.secretHint")}
                >
                  <span className="contact-editor__row">
                    <span>
                      {point.previousSecretUntil === null || point.previousSecretUntil === undefined
                        ? t("alerting.contactPage.secretSet")
                        : t("alerting.contactPage.secretRenewed", {
                            at: time(point.previousSecretUntil),
                          })}
                    </span>
                    <Button
                      size="small"
                      loading={rotate.isPending}
                      onClick={() => rotate.mutate(point)}
                    >
                      {t("alerting.contact.rotate")}
                    </Button>
                  </span>
                </Field>
              )
            ) : null}
            {draft.kind === "mail" ? null : (
              <div className="contact-editor__fields">
                <Checkbox
                  id={`${ids}-tls`}
                  checked={draft.tlsSkipVerify}
                  aria-invalid={errorAt("tls") === undefined ? undefined : true}
                  aria-describedby={errorAt("tls") === undefined ? undefined : `${ids}-tls-error`}
                  onChange={(event) => {
                    const next = event.currentTarget.checked;
                    const patch: Partial<Draft> = { tlsSkipVerify: next };
                    // Slack and Teams keep their URL as the secret: changing the check needs it
                    // again, and back at the stored value it does not.
                    if (chat && point !== null) {
                      const stored = point.tlsSkipVerify === true;
                      if (next !== stored) Object.assign(patch, { url: "", replacing: true });
                      else Object.assign(patch, { url: "", replacing: false });
                    }
                    set(patch);
                  }}
                  label={t("alerting.contact.tlsSkip")}
                  description={t(
                    chat ? "alerting.contact.tlsSkipHintChat" : "alerting.contact.tlsSkipHint",
                  )}
                />
                {errorAt("tls") === undefined ? null : (
                  <Notice tone="danger" id={`${ids}-tls-error`} role="alert">
                    {errorAt("tls")}
                  </Notice>
                )}
                <div role="status">
                  {draft.tlsSkipVerify ? (
                    <Notice tone="warning">{t("alerting.contact.tlsSkipWarning")}</Notice>
                  ) : null}
                </div>
                <TrustedCertificateRow
                  value={draft.tlsPin}
                  stored={initial.tlsPin}
                  onChange={(tlsPin) => set({ tlsPin })}
                />
              </div>
            )}
            <Field id={`${ids}-language`} label={t("alerting.contact.language")}>
              <Select
                value={draft.language}
                onChange={(value) => set({ language: value === "en" ? "en" : "de" })}
              >
                <option value="de">{t("alerting.contact.german")}</option>
                <option value="en">{t("alerting.contact.english")}</option>
              </Select>
            </Field>
            {draft.kind === "jira" ? (
              <Hint>{t("alerting.jira.content")}</Hint>
            ) : draft.kind === "mail" || chat ? (
              <Field
                readOnlyValue
                label={t("alerting.contact.content")}
                hint={t(
                  draft.kind === "mail"
                    ? "alerting.contact.sender"
                    : draft.kind === "slack"
                      ? "alerting.contact.slackContent"
                      : "alerting.contact.teamsContent",
                )}
              >
                <GroupedMessage
                  kind={draft.kind === "mail" ? "mail" : draft.kind === "slack" ? "slack" : "teams"}
                  group={sampleGroup(t, org?.name ?? "", uiLanguage)}
                />
              </Field>
            ) : (
              <Field
                readOnlyValue
                label={t("alerting.contact.verify")}
                hint={t("alerting.contact.verifyHint")}
              >
                <CodeSample label={t("alerting.contact.verify")}>
                  {[
                    "POST /… HTTP/1.1",
                    "Content-Type: application/json",
                    "Kalzit-Event: firing",
                    "Kalzit-Delivery: 01JCF3Q8W2…",
                    "Kalzit-Signature: t=<unix>,v1=<hex>",
                    "",
                    `// v1 = HMAC-SHA256(secret, t + "." + body)`,
                  ].join("\n")}
                </CodeSample>
              </Field>
            )}
          </div>
        </Card>
        <Card
          title={t("alerting.contactPage.test")}
          titleAs="h2"
          padded
          headerEnd={
            <Button size="small" loading={test.isPending} onClick={runTest}>
              {t(tested === null ? "alerting.contactPage.runTest" : "alerting.contactPage.again")}
            </Button>
          }
        >
          <div className="contact-editor__fields" aria-live="polite">
            {tested === null ? null : (
              <Notice
                tone={tested.result?.ok === true ? "info" : "danger"}
                actions={
                  tested.result?.issueUrl === null || tested.result?.issueUrl === undefined ? (
                    offer === null ? undefined : (
                      <Button onClick={() => setTrusting(true)}>
                        {t("datasources.tlsTrust.offer")}
                      </Button>
                    )
                  ) : (
                    <a href={tested.result.issueUrl} target="_blank" rel="noreferrer noopener">
                      {t("alerting.jira.openIssue")}
                    </a>
                  )
                }
              >
                {[
                  tested.text,
                  tested.result === null ? null : t("alerting.contactPage.sample"),
                  point === null || changes.length > 0 ? t("alerting.contactPage.notSaved") : null,
                ]
                  .filter((part) => part !== null)
                  .join(" ")}
              </Notice>
            )}
            <Hint>{t("alerting.contactPage.testHint")}</Hint>
          </div>
        </Card>
        <FormAlert>{errorAt("form")}</FormAlert>
      </div>
      <SaveBar
        placement="form"
        changes={changes.map((part) => t(PART_LABELS[part]))}
        always={point === null}
        // A renewed secret raises the version: saved once that is read.
        saving={save.isPending || rotate.isPending}
        onSave={() => submit(stored?.version ?? 0)}
        onDiscard={
          stored === undefined
            ? undefined
            : () => {
                form.startOver(conflict ?? stored);
                save.reset();
              }
        }
      />
      {leave.dialog}
      <ConfirmDialog
        open={confirmTest}
        title={t("alerting.jira.testTitle", { name: draft.name.trim() })}
        confirmLabel={t("alerting.jira.testConfirm")}
        onConfirm={() => {
          setConfirmTest(false);
          sendTest();
        }}
        onCancel={() => setConfirmTest(false)}
      >
        {t("alerting.jira.testText")}
      </ConfirmDialog>
      {offer === null || !trusting ? null : (
        <TrustCertificateDialog
          offer={offer}
          onConfirm={() => {
            // Trusted in the form: saved with the next save, tested with the next test.
            set({ tlsPin: offer.sha256 });
            setTrusting(false);
            setOffer(null);
          }}
          onClose={() => setTrusting(false)}
        />
      )}
      <SecretDialog
        value={secret}
        onClose={() => {
          const openAfter = secret?.openAfter;
          setSecret(null);
          rotate.reset();
          if (openAfter !== undefined) {
            void navigate({
              to: "/alerting/contact-points/$contactPointId",
              params: { contactPointId: openAfter },
              replace: true,
            });
          }
        }}
      />
    </Page>
  );
}
