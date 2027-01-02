import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { isApiError } from "../../api/client";
import type { CertificateOffer } from "../../api/generated/shapes";
import { BackLink } from "../../components/BackLink";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { Button, buttonClass } from "../../components/Button";
import { DisclosureSection } from "../../components/Disclosure";
import { EmptyState } from "../../components/EmptyState";
import { Field, FieldError, FieldHint, FieldLabel, Input, Textarea } from "../../components/Field";
import { FormAlert } from "../../components/FormAlert";
import { Hint } from "../../components/Hint";
import { Icon } from "../../components/Icon";
import { Notice } from "../../components/Notice";
import { Page, PageActions } from "../../components/Page";
import { SegmentedControl } from "../../components/SegmentedControl";
import { TextField } from "../../components/TextField";
import { useEllipsisTitle } from "../../components/useEllipsisTitle";
import { hasMessage, type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { showErrorToast } from "../../lib/toasts";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { OrgUnavailable } from "../../org/OrgUnavailable";
import { useCurrentOrg, useOrgLoadFailure, useOrgPermissions } from "../../org/useOrg";
import { useLeaveGuard } from "../../shell/useLeaveGuard";
import { Dialog } from "../dashboards/ui/Dialog";
import { errorCodeMessage, errorMessage } from "../dashboards/ui/errors";
import {
  checkHealth,
  createDatasource,
  DATASOURCES_KEY,
  type Datasource,
  type DatasourceKind,
  datasourceQuery,
  type Health,
  type HealthWarning,
  kindsQuery,
  type SettingSpec,
  setDefaultDatasource,
  testDatasource,
} from "./api";
import {
  connectionFields,
  hasHost,
  MASK,
  maskPassword,
  parseConnectionString,
  supportsConnectionString,
  toConnectionString,
} from "./connectionString";
import {
  carriedKey,
  type FormFields,
  initialValue,
  mergeTyped,
  type SecretState,
  startFields,
  type Typed,
} from "./formFields";
import { KindMark, kindSummary } from "./kindMarks";
import { NetworkProfileField } from "./NetworkProfileField";
import { errorReason, reasonText } from "./reasons";
import {
  CHIP_TEXT_KEYS,
  groupSettings,
  KIND_PICKER_GROUPS,
  openAtFirst,
  pickerGroup,
  type Section,
  type SummaryPart,
  settingShown,
  summarize,
} from "./settingSections";
import { TrustCertificateDialog, TrustedCertificateRow } from "./TrustCertificate";
import { PIN_FIELD, plainUrl, SKIP_VERIFY_FIELDS, skipsVerify } from "./tlsTrust";
import "./datasources.css";
import { Checkbox } from "../../components/Checkbox";
import { Select } from "../../components/Select";

const newRoute = getRouteApi("/_app/data-sources/new");

/**
 * Server-provided label keys are used when this UI knows them; a plugin field's label from its
 * manifest in the UI's language (English when it has none); otherwise the field name.
 */
export function settingLabel(t: Translate, spec: SettingSpec, language: string): string {
  if (hasMessage(spec.labelKey)) {
    return t(spec.labelKey as MessageKey);
  }
  return spec.labels?.[language] ?? spec.labels?.en ?? spec.name;
}

/**
 * A field's help: Kalzit's own (`<labelKey>Help`), else a plugin field's from its manifest, in the
 * UI's language or English.
 */
function settingHelp(t: Translate, spec: SettingSpec, language: string): string | undefined {
  const own = `${spec.labelKey}Help`;
  if (hasMessage(own)) {
    return t(own);
  }
  return spec.help?.[language] ?? spec.help?.en;
}

/** An option of a select field as the catalog names it (`<labelKey>.<option>`), else as sent. */
function optionLabel(t: Translate, spec: SettingSpec, option: string): string {
  const key = `${spec.labelKey}.${option}`;
  return hasMessage(key) ? t(key) : option;
}

/** The line under a kind's name: its summary, or for a plugin kind who publishes it. */
export function kindLine(t: Translate, kind: DatasourceKind): string | null {
  if (kind.plugin !== undefined) {
    return t("datasources.plugin.line", {
      publisher: kind.plugin.publisher ?? t("datasources.plugin.noPublisher"),
      version: kind.plugin.version,
    });
  }
  return kindSummary(t, kind.kind);
}

/**
 * One kind in the picker: the link names the product, the summary below describes it in up to
 * two lines (UI-7). While the summary is cut, the link's title holds it whole: the summary lets
 * clicks pass through to the link, so it shows no tooltip of its own.
 */
function KindOption({
  kind,
  chosen,
  summaryId,
}: {
  kind: DatasourceKind;
  chosen: boolean;
  summaryId: string;
}) {
  const { t } = useI18n();
  const line = kindLine(t, kind);
  const cut = useEllipsisTitle<HTMLSpanElement>(line ?? "", { lines: true });
  return (
    <li className="ds-kinds__item">
      {/* Named by the product alone; the summary next to it describes the link. */}
      <Link
        to="/data-sources/new"
        search={{ kind: kind.kind }}
        className="ds-kinds__link"
        aria-describedby={summaryId}
        title={cut.title}
      >
        <KindMark kind={kind.kind} small name={kind.name} />
        <span className="ds-kinds__name">{kind.name}</span>
        {chosen ? (
          <span className="ds-kinds__check" aria-hidden="true">
            <Icon name="check" />
          </span>
        ) : null}
      </Link>
      <span ref={cut.ref} className="ds-kinds__summary" id={summaryId}>
        {/* A plugin kind names its publisher here, as plain text like a summary. */}
        {line}
      </span>
    </li>
  );
}

/** The read-only login advice of the kind (`hintKey`), or the general one for unknown keys. */
function readOnlyHint(t: Translate, kind: DatasourceKind): string {
  return hasMessage(kind.hintKey) ? t(kind.hintKey as MessageKey) : t("datasources.readOnly.lead");
}

/**
 * Text for a field the server named in an error: its reason when the server sent one (see
 * reasons.ts), else a refused target and a name in use are said as such, and anything else is a
 * value the server did not accept.
 */
function serverFieldText(
  t: Translate,
  error: unknown,
  secretFields: readonly string[],
): { field: string; text: string } | null {
  if (!isApiError(error) || error.field === undefined) {
    return null;
  }
  const field = error.field.replace(/^(settings|secrets)\./, "");
  if (field === "settings" || field === "secrets") {
    return null;
  }
  const reason = errorReason(error);
  const reasoned = reason === undefined ? undefined : reasonText(t, reason);
  if (reasoned !== undefined) {
    return { field, text: reasoned };
  }
  // A secret named in a 422: the target moved and the secret has to be entered again.
  if (error.code === "validation" && secretFields.includes(field)) {
    return { field, text: t("datasources.secret.reenter") };
  }
  if (error.code === "datasource_target_blocked") {
    return { field, text: t("errors.datasource_target_blocked") };
  }
  if (error.code === "conflict" && field === "name") {
    return { field, text: t("datasources.form.nameTaken") };
  }
  if (error.code === "validation") {
    return { field, text: t("validation.serverRejected") };
  }
  return null;
}

function useWriteAccess() {
  const org = useCurrentOrg();
  const permissions = useOrgPermissions();
  return { org, permissions, canWrite: permissions.has("datasources:write") };
}

function NoAccess() {
  const { t } = useI18n();
  return (
    <EmptyState icon="lock" title={t("datasources.forbidden.title")}>
      {t("datasources.forbidden.textWrite")}
    </EmptyState>
  );
}

export function NewDataSourcePage() {
  const { t } = useI18n();
  useDocumentTitle("datasources.new.title");
  const { org, permissions, canWrite } = useWriteAccess();
  const orgLoad = useOrgLoadFailure();
  // The kinds take the whole width; the form of the chosen one keeps its own.
  const { kind } = newRoute.useSearch();
  let body = null;
  if (org !== undefined && canWrite) {
    body = <NewDataSource orgId={org.id} />;
  } else if (orgLoad.failed) {
    body = <OrgUnavailable onRetry={orgLoad.retry} />;
  } else if (permissions.loaded) {
    body = <NoAccess />;
  }
  return (
    <>
      <Breadcrumbs
        crumbs={[
          { label: t("datasources.title"), link: { to: "/data-sources", search: {} } },
          { label: t("datasources.new.title") },
        ]}
      />
      <Page
        title={t("datasources.new.title")}
        lead={t("datasources.new.lead")}
        width={kind === undefined ? "full" : "content"}
      >
        {body}
      </Page>
    </>
  );
}

/** Whether a move within the add page goes to another kind: its form starts empty. */
function anotherKind(current: { search: object }, next: { search: object }): boolean {
  const kindOf = (search: object) => ("kind" in search ? search.kind : undefined);
  return kindOf(current.search) !== kindOf(next.search);
}

function NewDataSource({ orgId }: { orgId: string }) {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { kind: chosen, from } = newRoute.useSearch();
  const [dirty, setDirty] = useState(false);
  const leave = useLeaveGuard(
    dirty,
    t("datasources.edit.leaveText"),
    undefined,
    undefined,
    anotherKind,
  );
  const pickerId = useId();
  const [search, setSearch] = useState("");
  const kinds = useQuery(kindsQuery(orgId));
  // Duplicate starts from another source of the same kind: its name and settings, not secrets.
  const original = useQuery({ ...datasourceQuery(orgId, from ?? ""), enabled: from !== undefined });
  const prefill =
    original.data === undefined || original.data.kind !== chosen
      ? undefined
      : {
          ...original.data,
          name: t("datasources.duplicate.name", { name: original.data.name }),
          secrets: {},
        };
  const create = useMutation({
    mutationFn: async ({ output }: CreateRequest) => {
      const created = await createSource(output);
      // A passing test of exactly what is saved is tested again on the stored source, so the
      // server keeps it as the source's latest test (the list shows it, not "Not tested").
      const tested = test.data?.ok === true && sameTarget(test.variables, output);
      await Promise.all([
        output.isDefault === true
          ? setDefaultDatasource(orgId, created.id, true).catch((error: unknown) =>
              showErrorToast(errorMessage(t, error)),
            )
          : null,
        tested ? checkHealth(orgId, created.id).catch(() => undefined) : null,
      ]);
      return created;
    },
    onSuccess: async (created, { typed }) => {
      await queryClient.invalidateQueries({ queryKey: [DATASOURCES_KEY, orgId] });
      // Something typed after the source was sent is not in it: its own page opens with it, as
      // unsaved changes. Kept in memory only, for it may hold a password.
      const later = typed();
      if (later !== null) {
        queryClient.setQueryData(carriedKey(orgId, created.id), later);
      }
      leave.release();
      await navigate({
        to: "/data-sources/$datasourceId",
        params: { datasourceId: created.id },
      });
    },
  });
  // Tests what the form holds without saving it; saving needs no test first.
  const test = useMutation({
    mutationFn: (output: FormOutput) =>
      testDatasource(orgId, {
        kind: chosen ?? "",
        settings: output.settings ?? {},
        secrets: setSecrets(output),
      }),
  });
  // A test and a refusal belong to the kind they were made with, a running one's answer too.
  const resetTest = test.reset;
  const resetCreate = create.reset;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the kind is the trigger
  useEffect(() => {
    resetTest();
    resetCreate();
  }, [chosen, resetTest, resetCreate]);
  function setSecrets(input: FormOutput) {
    return Object.fromEntries(
      Object.entries(input.secrets).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  }
  function createSource(input: FormOutput) {
    return createDatasource(orgId, {
      name: input.name,
      kind: chosen ?? "",
      settings: input.settings ?? {},
      secrets: setSecrets(input),
    });
  }

  if (kinds.isPending || (from !== undefined && original.isPending)) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  if (kinds.isError) {
    return <FormAlert>{errorMessage(t, kinds.error)}</FormAlert>;
  }
  const kind = kinds.data.find((k) => k.kind === chosen);
  const needle = search.trim().toLocaleLowerCase(language);
  const matches = kinds.data.filter((option) =>
    [option.name, option.kind, kindLine(t, option) ?? ""].some((text) =>
      text.toLocaleLowerCase(language).includes(needle),
    ),
  );
  const step = kind === undefined ? 1 : create.isPending ? 3 : 2;
  return (
    <div className={kind === undefined ? "ds-new" : "ds-new ds-new--chosen"}>
      <PageActions>
        <Stepper current={step} />
      </PageActions>
      {/* While the source is being added its kind is settled. */}
      <section className="ds-kinds" aria-labelledby={`${pickerId}-title`} inert={create.isPending}>
        <div className="ds-kinds__head">
          {/* The count stays out of the heading, so the heading is named "Kind" alone. */}
          <div className="ds-kinds__title">
            <h2 id={`${pickerId}-title`}>{t("datasources.new.pickKind")}</h2>
            <span className="ds-kinds__count">
              {t("datasources.new.kindCount", { count: kinds.data.length })}
            </span>
          </div>
          <div className="ds-search ds-kinds__search">
            <Icon name="search" />
            <label className="visually-hidden" htmlFor={`${pickerId}-search`}>
              {t("datasources.new.searchKinds")}
            </label>
            <Input
              id={`${pickerId}-search`}
              type="search"
              className="ds-search__input"
              placeholder={t("datasources.new.searchKindsPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          </div>
        </div>
        {matches.length === 0 ? (
          <p className="ds-kinds__none">{t("datasources.new.noKind")}</p>
        ) : null}
        {KIND_PICKER_GROUPS.map((group) => {
          const options = matches.filter((option) => pickerGroup(option.kind) === group);
          if (options.length === 0) {
            return null;
          }
          return (
            <div key={group} className="ds-kinds__group">
              <h3 className="ds-kinds__group-title" id={`${pickerId}-${group}`}>
                {t(`datasources.new.group.${group}`)}
                {group === "plugins" ? (
                  <span className="ds-kinds__group-note">
                    {" "}
                    {t("datasources.new.group.pluginsNote")}
                  </span>
                ) : null}
              </h3>
              <ul className="ds-kinds__list" aria-labelledby={`${pickerId}-${group}`}>
                {options.map((option) => (
                  <KindOption
                    key={option.kind}
                    kind={option}
                    chosen={option.kind === chosen}
                    summaryId={`${pickerId}-${option.kind}`}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </section>
      {kind === undefined ? null : (
        <aside
          className="ds-new__kind"
          aria-label={t("datasources.new.pickKind")}
          inert={create.isPending}
        >
          <p className="ds-side__title">{kind.name}</p>
          <p className="ds-card__sub">{kindLine(t, kind)}</p>
          <div>
            <BackLink link={{ to: "/data-sources/new", search: {} }}>
              {t("datasources.new.changeKind")}
            </BackLink>
          </div>
        </aside>
      )}
      <div className="ds-new__form">
        {kind === undefined ? (
          <div className="ds-card ds-card--empty">
            <EmptyState icon="dataSources" title={t("datasources.new.noneChosen")}>
              {t("datasources.new.noneChosenText")}
            </EmptyState>
          </div>
        ) : (
          <SettingsForm
            key={kind.kind}
            kind={kind}
            initial={undefined}
            prefill={prefill}
            busy={create.isPending}
            error={create.error}
            submitLabel={t("datasources.form.create")}
            title={t("datasources.new.connect", { kind: kind.name })}
            onSubmit={(output, typed) => create.mutate({ output, typed })}
            onDirtyChange={setDirty}
            offerDefault
            // This page is for members who may add sources, which is what testing takes.
            onTest={(output) => test.mutate(output)}
            onEdited={test.reset}
            testing={test.isPending}
            certificate={test.data?.certificate}
            status={
              <HealthResult
                health={test.data ?? null}
                error={test.error}
                play
                empty={
                  <div className="ds-test-status" data-state="untested">
                    <span className="ds-status__dot" aria-hidden="true" />
                    <div>
                      <strong>{t("datasources.new.untested")}</strong>
                      <FieldHint>{t("datasources.new.untestedText")}</FieldHint>
                    </div>
                  </div>
                }
              />
            }
            cancel={
              <Link to="/data-sources" search={{}} className={buttonClass({ variant: "ghost" })}>
                {t("datasources.form.cancel")}
              </Link>
            }
          />
        )}
      </div>
      {leave.dialog}
    </div>
  );
}

const STEPS = ["kind", "connection", "test"] as const;

/** Where the user is in adding a source: done steps get a check, the current one is marked. */
function Stepper({ current }: { current: number }) {
  const { t } = useI18n();
  return (
    <ol className="ds-steps" aria-label={t("datasources.new.steps")}>
      {STEPS.map((step, index) => {
        const number = index + 1;
        const state = number < current ? "done" : number === current ? "current" : "next";
        return (
          <li
            key={step}
            className="ds-steps__step"
            data-state={state}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className="ds-steps__mark" aria-hidden="true">
              {state === "done" ? <Icon name="check" /> : number}
            </span>
            <span className="ds-steps__label">{t(`datasources.new.stepName.${step}`)}</span>
            {state === "done" ? (
              <span className="visually-hidden">{t("datasources.new.stepDone")}</span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

interface CreateRequest {
  output: FormOutput;
  /** What was typed since it was sent; null while the form still holds just that. */
  typed: () => Typed | null;
}

export interface SaveRequest extends CreateRequest {
  /** The `updatedAt` the change is made on. */
  expected: number | undefined;
}

export interface Conflict {
  /** The data source as it is stored now. */
  stored: Datasource;
  /** What was refused: a save of the form's output, or the delete. */
  retry: ({ kind: "save" } & CreateRequest) | { kind: "delete" };
}

/**
 * Someone else changed the source after this form started. Loading the stored source is the
 * default; the refused save or delete can also go through over it. Closing the question decides
 * nothing: what was typed stays, and the next save asks again.
 */
export function ConflictDialog({
  conflict,
  onClose,
  onLoadStored,
  onOverwrite,
}: {
  conflict: Conflict;
  onClose: () => void;
  onLoadStored: () => void;
  onOverwrite: () => void;
}) {
  const { t } = useI18n();
  const deleting = conflict.retry.kind === "delete";
  return (
    <Dialog
      title={t("datasources.conflict.title")}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onLoadStored} data-autofocus>
            {t("datasources.conflict.loadStored")}
          </Button>
          <Button variant="primary" onClick={onOverwrite}>
            {deleting
              ? t("datasources.conflict.deleteAnyway")
              : t("datasources.conflict.overwrite")}
          </Button>
        </>
      }
    >
      <p>
        {deleting
          ? t("datasources.conflict.deleteText", { name: conflict.stored.name })
          : t("datasources.conflict.text", { name: conflict.stored.name })}
      </p>
    </Dialog>
  );
}

/**
 * What a connection test found, below its heading: the reason in the UI's language (with the
 * source's own wording in it), else the failure's code and the server's text.
 */
function healthText(t: Translate, health: Health) {
  const text =
    health.reason === undefined
      ? undefined
      : reasonText(t, { reason: health.reason, params: health.params, fallback: health.message });
  if (text !== undefined) {
    return <span className="ds-health__message">{text}</span>;
  }
  return (
    <>
      {health.ok || health.code === undefined ? null : (
        <span>{errorCodeMessage(t, health.code)}</span>
      )}
      {health.message === "" ? null : <span className="ds-health__message">{health.message}</span>}
    </>
  );
}

/**
 * What a passed connection test found that needs attention (TigerGraph: REST++ without
 * authentication), as a quiet neutral notice: the source works, saving stays allowed.
 */
export function HealthWarnings({ warnings }: { warnings: HealthWarning[] }) {
  const { t } = useI18n();
  if (warnings.length === 0) return null;
  return (
    <Notice icon="alert" className="ds-warnings">
      <div className="ds-health">
        <strong>{t("datasources.health.warnings")}</strong>
        {warnings.map((warning) => (
          <span key={warning.reason} className="ds-health__message">
            {reasonText(t, {
              reason: warning.reason,
              params: warning.params,
              fallback: warning.message,
            }) ?? warning.message}
          </span>
        ))}
      </div>
    </Notice>
  );
}

/** The outcome of "Test connection", in a live region so it is announced. */
export function HealthResult({
  health,
  error,
  empty = null,
  warnings = true,
  play = false,
}: {
  health: Health | null;
  error: Error | null;
  /** What shows before any test. */
  empty?: ReactNode;
  /** Whether the result shows its warnings (off where the page shows them on its own). */
  warnings?: boolean;
  /** A result the person just asked for: its check draws itself once. */
  play?: boolean;
}) {
  const { t } = useI18n();
  let content = empty;
  if (error !== null) {
    content = <Notice tone="danger">{errorMessage(t, error)}</Notice>;
  } else if (health !== null) {
    content = (
      <Notice tone={health.ok ? "success" : "danger"} playIcon={play}>
        <div className="ds-health">
          <strong>
            {health.ok
              ? t("datasources.health.ok", { ms: Math.round(health.latencyMs) })
              : t("datasources.health.failed")}
          </strong>
          {healthText(t, health)}
        </div>
      </Notice>
    );
    if (warnings) {
      content = (
        <>
          {content}
          <HealthWarnings warnings={health.ok ? (health.warnings ?? []) : []} />
        </>
      );
    }
  }
  // One live region that stays mounted, so the result is announced when it arrives.
  return (
    <div role="status" aria-live="polite" className="ds-health-region">
      {content}
    </div>
  );
}

/** Before the first test: says what the test checks. */
export function UntestedNote() {
  const { t } = useI18n();
  return (
    <div className="ds-test-status" data-state="untested">
      <span className="ds-status__dot" aria-hidden="true" />
      <div>
        <strong>{t("datasources.new.untested")}</strong>
        <FieldHint>{t("datasources.edit.untestedText")}</FieldHint>
      </div>
    </div>
  );
}

/**
 * What the form produces; secrets follow the API's patch semantics (absent keep, null remove).
 * `settings` is left out when nothing in them changed.
 */
export interface FormOutput {
  name: string;
  settings?: Record<string, unknown>;
  secrets: Record<string, string | null>;
  /** Whether the source is to be the organization's default; absent unless changed in the form. */
  isDefault?: boolean;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Whether a form's test checked what is saved now: the same settings and secrets (the name and
 * the default do not change where the source connects).
 */
export function sameTarget(tested: FormOutput | undefined, saved: FormOutput): boolean {
  return (
    tested !== undefined &&
    sameJson(tested.settings, saved.settings) &&
    sameJson(tested.secrets, saved.secrets)
  );
}

interface SettingsFormProps {
  kind: DatasourceKind;
  /** The stored data source when editing; undefined when adding. */
  initial: Datasource | undefined;
  busy: boolean;
  error: Error | null;
  submitLabel: string;
  /** `typed` says, also later, what was typed since the output was sent. */
  onSubmit: (output: FormOutput, typed: () => Typed | null) => void;
  /** Tests what the form holds, saved or not; without it the form offers no test. */
  onTest?: (output: FormOutput) => void;
  testing?: boolean;
  saved?: boolean;
  /** The caller may use the source but not change it: fields show, nothing can be saved. */
  readOnly?: boolean;
  /** The caller may change the source but not where it connects: target fields are locked. */
  targetLocked?: boolean;
  /** The card's heading; the kind's name when left out. */
  title?: string;
  /** One line under the heading (the step and what the kind covers). */
  subtitle?: string | undefined;
  /** The test status block above the buttons. */
  status?: ReactNode;
  /** The way out, left of the buttons. */
  cancel?: ReactNode;
  /** A source to start a new one from (Duplicate): its name and settings, never its secrets. */
  prefill?: Datasource | undefined;
  /** What was typed while the source was being added: the form starts with it, as unsaved. */
  carried?: Typed | undefined;
  /** Told whenever the form gets or loses unsaved changes (the page's leave guard). */
  onDirtyChange?: (dirty: boolean) => void;
  /** Told after every edit of a field, so a test result of what was entered before can go. */
  onEdited?: () => void;
  /** Offers "Default data source" (who may change the source); its value goes into the output. */
  offerDefault?: boolean;
  /**
   * The certificate the last test failed on, to trust instead (D12): the form offers "Diesem
   * Zertifikat vertrauen…", and a confirmation puts it into the form for the next save.
   */
  certificate?: CertificateOffer | undefined;
}

/** A whole number of at least 0, as the `number` setting type requires. */
const WHOLE_NUMBER = /^\d+$/;

/**
 * The settings form of one kind, rendered from the kind's schema. Secret fields are write-only:
 * a stored secret shows as "set" and can be replaced or removed, never read.
 */
export function SettingsForm({
  kind,
  initial,
  busy,
  error,
  submitLabel,
  onSubmit,
  onTest,
  testing = false,
  saved = false,
  readOnly = false,
  targetLocked = false,
  title,
  subtitle,
  status,
  cancel,
  prefill,
  carried,
  onDirtyChange,
  onEdited,
  offerDefault = false,
  certificate,
}: SettingsFormProps) {
  const { t } = useI18n();
  const plain = kind.settings.filter((spec) => !spec.secret);
  const secret = kind.settings.filter((spec) => spec.secret);
  // What the fields start with: the stored source, or the one a new source is copied from.
  const [start] = useState(() => {
    const fields = startFields(kind.settings, initial, prefill);
    return carried === undefined ? fields : mergeTyped(fields, carried);
  });
  const [name, setName] = useState(start.name);
  const [isDefault, setIsDefault] = useState(start.isDefault);
  // Sent only once changed here, so a save never undoes a default set elsewhere meanwhile.
  const [defaultTouched, setDefaultTouched] = useState(
    carried !== undefined && carried.now.isDefault !== carried.sent.isDefault,
  );
  const [values, setValues] = useState(start.values);
  const [secrets, setSecrets] = useState(start.secrets);
  const [connString, setConnString] = useState(start.unread);
  // The fields and the password before the connection string was edited.
  const [beforeString, setBeforeString] = useState({
    values: start.values,
    password: start.secrets.password,
  });
  const [useString, setUseString] = useState(start.unread !== "");
  const [connStringError, setConnStringError] = useState<string | undefined>(() =>
    connStringProblem(t, kind, start.unread),
  );
  // A string that cannot be read is something typed as well; one that can is in the fields.
  const unread = useString && connStringError !== undefined ? connString : "";
  const now: FormFields = { name, isDefault, values, secrets, unread };
  const [sent, setSent] = useState<FormFields | null>(null);
  // A save went through while something more was typed: the form stays, now on the stored source.
  // Fields not touched since the save take its values, so a change someone else made is not put
  // back by the next save; what was typed since stays.
  const [baseline, setBaseline] = useState(initial);
  if (initial !== baseline) {
    setBaseline(initial);
    const before = sent ?? startFields(kind.settings, baseline, prefill);
    const next = mergeTyped(startFields(kind.settings, initial, prefill), { now, sent: before });
    setName(next.name);
    setIsDefault(next.isDefault);
    setDefaultTouched(defaultTouched && isDefault !== before.isDefault);
    setValues(next.values);
    setSecrets(next.secrets);
    setBeforeString({ values: next.values, password: next.secrets.password });
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(carried !== undefined);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  // Whatever was typed after a test makes its result stale; the first run is no edit.
  const edited = useRef(false);
  const onEditedNow = useRef(onEdited);
  onEditedNow.current = onEdited;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the fields are the trigger
  useEffect(() => {
    if (edited.current) {
      onEditedNow.current?.();
    }
    edited.current = true;
  }, [name, values, secrets, unread]);
  // The fields as they are now, for the answer to a save.
  const latest = useRef(now);
  useEffect(() => {
    latest.current = { name, isDefault, values, secrets, unread };
  }, [name, isDefault, values, secrets, unread]);
  // A form that goes away (saved and started again, or left) holds nothing unsaved any more.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  const [focusInvalid, setFocusInvalid] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  // Fields shown only for one value of another (Jira's sign-in per deployment) leave the form,
  // and what is sent, while that field holds another value.
  // The trusted certificate has no field of its own: it shows while one is set or saved.
  const shown = (spec: SettingSpec) =>
    spec.name === PIN_FIELD
      ? values[PIN_FIELD] !== "" || initialValue(spec, initial) !== ""
      : settingShown(spec, values);
  const [trusting, setTrusting] = useState<CertificateOffer | null>(null);
  const offer =
    certificate !== undefined &&
    !readOnly &&
    !targetLocked &&
    // "Don't verify certificate" wins over a trusted one: nothing to offer while it is on.
    !skipsVerify(values) &&
    values[PIN_FIELD] !== certificate.sha256 &&
    kind.settings.some((spec) => spec.name === PIN_FIELD)
      ? certificate
      : undefined;
  const groups = groupSettings(kind.settings.filter(shown));
  const [openSections, setOpenSections] = useState<Partial<Record<Section, boolean>>>(() =>
    Object.fromEntries(groups.map(({ section, specs }) => [section, openAtFirst(section, specs)])),
  );
  const secretSet = (field: string) => {
    const state = secrets[field];
    return state?.mode === "set"
      ? state.value !== ""
      : state?.mode === "keep" && initial?.secrets[field]?.set === true;
  };

  const server = serverFieldText(
    t,
    error,
    secret.map((spec) => spec.name),
  );
  const fieldError = (field: string) =>
    errors[field] ??
    (field === "connectionString" ? connStringError : undefined) ??
    (server?.field === field ? server.text : undefined);

  /**
   * Whether a new source keeps no value for a field, so it follows the kind's default, also when
   * that changes later: the field is at its default and was not set in a source it is copied
   * from. Where and how securely the source connects is always kept as the form showed it, and so
   * is a plugin's own field, whose default its author may count on being sent.
   */
  function leftToTheDefault(spec: SettingSpec): boolean {
    const copied = prefill?.settings[spec.name];
    return (
      !spec.required &&
      !spec.target &&
      spec.labels === undefined &&
      (copied === undefined || copied === null) &&
      values[spec.name] === initialValue(spec, undefined)
    );
  }

  function validate(): FormOutput | null {
    const found: Record<string, string> = {};
    if (name.trim() === "") {
      found.name = t("datasources.form.nameRequired");
    }
    // Every field as the form holds it; undefined for an empty one.
    const parsed: Record<string, unknown> = {};
    for (const spec of plain) {
      if (!shown(spec)) {
        continue;
      }
      const value = values[spec.name];
      if (spec.type === "bool") {
        parsed[spec.name] = value === true;
        continue;
      }
      const text = String(value ?? "").trim();
      if (text === "") {
        if (spec.required) {
          found[spec.name] = t("datasources.form.required");
        }
        continue;
      }
      if (spec.type === "number") {
        if (!WHOLE_NUMBER.test(text)) {
          found[spec.name] = t("datasources.form.number");
          continue;
        }
        if (spec.name === "port" && (Number(text) < 1 || Number(text) > 65535)) {
          found[spec.name] = t("datasources.form.portRange");
          continue;
        }
        parsed[spec.name] = Number(text);
      } else {
        parsed[spec.name] = text;
      }
    }
    const stored = initial?.settings;
    let settings: Record<string, unknown> | undefined;
    if (stored === undefined) {
      const left = new Set(plain.filter(leftToTheDefault).map((spec) => spec.name));
      settings = Object.fromEntries(
        Object.entries(parsed).filter(([field, v]) => v !== undefined && !left.has(field)),
      );
    } else {
      // Only what the user changed: a default the form filled in for a field that is not stored
      // is no change, so a rename never touches the settings (or the stored secrets).
      const next: Record<string, unknown> = { ...stored };
      for (const spec of plain) {
        if (values[spec.name] === initialValue(spec, initial)) {
          continue;
        }
        if (parsed[spec.name] === undefined) {
          delete next[spec.name];
        } else {
          next[spec.name] = parsed[spec.name];
        }
      }
      settings = sameJson(next, stored) ? undefined : next;
    }
    // Changing where the source connects needs every stored secret again (or its removal), so a
    // stored password never goes to a new host unasked (docs/api/datasources.md, Update).
    const movesTarget =
      settings !== undefined &&
      stored !== undefined &&
      plain.some((spec) => spec.target && !sameJson(settings?.[spec.name], stored[spec.name]));
    const reenter: string[] = [];
    const secretOutput: Record<string, string | null> = {};
    for (const spec of secret) {
      if (!shown(spec)) {
        continue;
      }
      const state = secrets[spec.name] ?? { mode: "keep" };
      const isStored = initial?.secrets[spec.name]?.set === true;
      if (
        movesTarget &&
        isStored &&
        (state.mode === "keep" || (state.mode === "set" && state.value === ""))
      ) {
        found[spec.name] = t("datasources.secret.reenter");
        reenter.push(spec.name);
        continue;
      }
      if (state.mode === "remove") {
        if (spec.required) {
          found[spec.name] = t("datasources.form.required");
        }
        secretOutput[spec.name] = null;
      } else if (state.mode === "set") {
        if (state.value !== "") {
          secretOutput[spec.name] = state.value;
        } else if (spec.required && initial?.secrets[spec.name]?.set !== true) {
          found[spec.name] = t("datasources.form.required");
        }
      }
    }
    if (reenter.length > 0) {
      setSecrets((current) => ({
        ...current,
        ...Object.fromEntries(reenter.map((field) => [field, { mode: "set", value: "" }])),
      }));
    }
    // A string that could not be read would leave the fields at an older one: say so first.
    if (useString && connStringError !== undefined) {
      found.connectionString = connStringError;
    }
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFocusInvalid((count) => count + 1);
      return null;
    }
    const output: FormOutput = { name: name.trim(), secrets: secretOutput };
    if (settings !== undefined) {
      output.settings = settings;
    }
    if (offerDefault) {
      if (defaultTouched) {
        output.isDefault = isDefault;
      }
    }
    return output;
  }

  // After a failed submit, focus moves to the first field marked invalid, in form order.
  useEffect(() => {
    if (focusInvalid > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [focusInvalid]);

  function submit() {
    const output = validate();
    if (output === null) {
      return;
    }
    // Unsaved until the server took it: a refused save still asks before the page is left.
    setSent(now);
    onSubmit(output, () =>
      sameJson(latest.current, now) ? null : { now: latest.current, sent: now },
    );
  }

  /** Tests what is entered now; the form stays as it is, nothing is saved. */
  function testNow() {
    const output = validate();
    if (output !== null) {
      onTest?.(output);
    }
  }

  const change = (field: string, value: string | boolean) => {
    setValues((current) => {
      const next = { ...current, [field]: value };
      // A switch this choice hides is turned off, so a stored one is not kept unseen (Jira's
      // "Don't verify certificate" when the deployment goes from Data Center to Cloud).
      for (const spec of plain) {
        if (spec.type === "bool" && spec.showWhen?.field === field && !settingShown(spec, next)) {
          next[spec.name] = false;
        }
      }
      return next;
    });
    setDirty(true);
  };

  return (
    <form
      ref={formRef}
      className="ds-form ds-card"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="ds-card__head">
        <KindMark kind={kind.kind} name={kind.name} />
        <div className="ds-card__title">
          <h2>{title ?? kind.name}</h2>
          {subtitle === undefined ? null : <p className="ds-card__sub">{subtitle}</p>}
        </div>
        <span className="ds-badge">
          <Icon name="lock" />
          {t("datasources.form.readOnlyQueries")}
        </span>
      </div>
      <div className="ds-card__body">
        <Hint className="ds-card__hint">{readOnlyHint(t, kind)}</Hint>
        {readOnly ? (
          <p className="ds-locked">
            <Icon name="lock" />
            <span>{t("datasources.form.readOnlyAccess")}</span>
          </p>
        ) : targetLocked && plain.some((spec) => spec.target) ? (
          <p className="ds-locked">
            <Icon name="lock" />
            <span>{t("datasources.form.targetLocked")}</span>
          </p>
        ) : null}
        <FormAlert>{error === null || server !== null ? null : errorMessage(t, error)}</FormAlert>
        <TextField
          label={t("datasources.form.name")}
          value={name}
          onValueChange={(value) => {
            setName(value);
            setDirty(true);
          }}
          error={fieldError("name")}
          autoComplete="off"
          required
          disabled={readOnly}
        />
        {offerDefault && !readOnly ? (
          <Checkbox
            label={t("datasources.default.field")}
            description={t("datasources.default.hint")}
            checked={isDefault}
            onChange={(event) => {
              setIsDefault(event.currentTarget.checked);
              setDefaultTouched(true);
              setDirty(true);
            }}
          />
        ) : null}
      </div>
      {/* Per section, each in the kind's own order, so a password follows its user name. */}
      {groups.map(({ section, specs }) => {
        const hasError = specs.some((spec) => fieldError(spec.name) !== undefined);
        const stringMode = section === "connection" && useString && !readOnly;
        return (
          <FormSection
            key={section}
            section={section}
            open={openSections[section] === true || hasError}
            onToggle={() =>
              setOpenSections((current) => ({ ...current, [section]: !current[section] }))
            }
            summary={summarize(specs, values, secretSet, section === "behavior")}
            specs={specs}
            locked={readOnly || (targetLocked && specs.some((spec) => spec.target))}
          >
            {section === "cache" ? <FieldHint>{t("datasources.cache.hint")}</FieldHint> : null}
            {section === "connection" && supportsConnectionString(kind.kind) && !readOnly ? (
              <ConnectionStringBlock
                kind={kind}
                values={values}
                text={connString}
                onText={setConnString}
                onTyped={() => setDirty(true)}
                stringMode={useString}
                onMode={(next) => {
                  setUseString(next);
                  if (next) {
                    setBeforeString({ values, password: secrets.password });
                  }
                }}
                disabled={targetLocked}
                error={fieldError("connectionString")}
                onError={(text) => {
                  setConnStringError(text);
                  setErrors(({ connectionString: _, ...rest }) => rest);
                }}
                onCutLogin={() => {
                  // What was read while typing took pieces of the login for the host.
                  const { values: kept, password } = beforeString;
                  const fields = connectionFields(kind.kind).filter((name) => name in kept);
                  setValues((current) => ({
                    ...current,
                    ...Object.fromEntries(fields.map((name) => [name, kept[name] ?? ""])),
                  }));
                  if (password !== undefined) {
                    setSecrets((current) => ({ ...current, password }));
                  }
                }}
                onParsed={(parsed, password) => {
                  setValues((current) => ({ ...current, ...parsed }));
                  if (password !== "unchanged") {
                    // A string without a password takes back one typed before; a stored one
                    // stays stored, as when the form opened.
                    const next: SecretState =
                      password !== undefined && password !== ""
                        ? { mode: "set", value: password }
                        : initial?.secrets.password?.set === true
                          ? { mode: "keep" }
                          : { mode: "set", value: "" };
                    setSecrets((current) => ({ ...current, password: next }));
                  }
                  setDirty(true);
                }}
              />
            ) : null}
            {specs.map((spec) =>
              stringMode &&
              connectionFields(kind.kind).includes(spec.name) &&
              fieldError(spec.name) === undefined ? null : spec.name === PIN_FIELD ? (
                <Fragment key={spec.name}>
                  <TrustedCertificateRow
                    value={String(values[PIN_FIELD] ?? "")}
                    stored={String(initialValue(spec, initial))}
                    disabled={readOnly || targetLocked}
                    onChange={(value) => change(PIN_FIELD, value)}
                  />
                  {fieldError(PIN_FIELD) === undefined ? null : (
                    <Notice tone="danger" role="alert">
                      {fieldError(PIN_FIELD)}
                    </Notice>
                  )}
                </Fragment>
              ) : !spec.secret ? (
                <Fragment key={spec.name}>
                  <SettingField
                    spec={spec}
                    kindName={kind.kind}
                    value={values[spec.name] ?? ""}
                    error={fieldError(spec.name)}
                    onChange={(value) => change(spec.name, value)}
                    disabled={readOnly || (targetLocked && spec.target)}
                  />
                  {SKIP_VERIFY_FIELDS.includes(spec.name) ? (
                    <SkipVerifyNotes on={values[spec.name] === true} />
                  ) : null}
                </Fragment>
              ) : readOnly ? null : (
                <SecretField
                  key={spec.name}
                  spec={spec}
                  state={secrets[spec.name] ?? { mode: "keep" }}
                  stored={initial?.secrets[spec.name]?.set === true}
                  error={fieldError(spec.name)}
                  onChange={(state) => {
                    setSecrets((current) => ({ ...current, [spec.name]: state }));
                    setDirty(true);
                  }}
                />
              ),
            )}
            {section === "connection" ? (
              <div role="status">
                {plainUrl(values) ? (
                  <Notice tone="warning">{t("datasources.tlsTrust.plainWarning")}</Notice>
                ) : null}
              </div>
            ) : null}
            {section === "connection" &&
            supportsConnectionString(kind.kind) &&
            !readOnly &&
            !useString ? (
              <ConnectionStringPreview
                kind={kind}
                values={values}
                passwordSet={secretSet("password")}
              />
            ) : null}
          </FormSection>
        );
      })}
      {status === undefined && offer === undefined ? null : (
        <div className="ds-card__status">
          {status}
          {offer === undefined ? null : (
            <div className="trust-cert-offer">
              <Button onClick={() => setTrusting(offer)}>{t("datasources.tlsTrust.offer")}</Button>
            </div>
          )}
        </div>
      )}
      {trusting === null ? null : (
        <TrustCertificateDialog
          offer={trusting}
          onClose={() => setTrusting(null)}
          onConfirm={() => {
            change(PIN_FIELD, trusting.sha256);
            setOpenSections((current) => ({ ...current, tls: true }));
            setTrusting(null);
          }}
        />
      )}
      {readOnly ? null : (
        <div className="ds-card__actions">
          {cancel}
          <span className="ds-form__saved" role="status">
            {saved && !dirty ? t("datasources.form.saved") : ""}
          </span>
          {onTest === undefined ? null : (
            <Button disabled={busy || testing} aria-busy={testing || undefined} onClick={testNow}>
              <Icon name="refresh" />
              {testing ? t("datasources.health.testing") : t("datasources.health.test")}
            </Button>
          )}
          <Button variant="primary" type="submit" disabled={busy} aria-disabled={busy}>
            {busy ? t("datasources.form.saving") : submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

/**
 * Below the switch that turns the certificate check off: that a CA certificate is the better way,
 * and while it is on, a calm warning of what it means.
 */
function SkipVerifyNotes({ on }: { on: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <Hint>{t("datasources.tlsTrust.skipHint")}</Hint>
      <div role="status">
        {on ? <Notice tone="warning">{t("datasources.tlsTrust.skipWarning")}</Notice> : null}
      </div>
    </>
  );
}

/**
 * One section of the form, as a disclosure: its title and, while closed, the values set in it.
 * Closed content stays mounted (hidden), so what was typed is kept.
 */
function FormSection({
  section,
  open,
  onToggle,
  summary,
  specs,
  locked = false,
  children,
}: {
  section: Section;
  open: boolean;
  onToggle: () => void;
  summary: SummaryPart[];
  specs: readonly SettingSpec[];
  /** Some of its fields cannot be changed by the caller: marked with a lock. */
  locked?: boolean;
  children: ReactNode;
}) {
  const { t, language } = useI18n();
  const shown = summary.slice(0, 3);
  const label = (name: string) => {
    const spec = specs.find((candidate) => candidate.name === name);
    return spec === undefined ? name : settingLabel(t, spec, language);
  };
  const chipText = (name: string) => {
    const key = CHIP_TEXT_KEYS[name];
    return key === undefined ? undefined : t(key);
  };
  return (
    <DisclosureSection
      title={t(`datasources.section.${section}`)}
      open={open}
      onToggle={onToggle}
      summary={
        shown.length === 0 ? undefined : (
          <>
            {shown.map((part, index) => {
              const short = part.type === "on" ? chipText(part.name) : undefined;
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: the parts follow the fields' fixed order
                <Fragment key={index}>
                  {index > 0 ? " " : null}
                  {part.type === "on" && short !== undefined ? (
                    // The short text is what shows; the button's name and the tooltip keep the
                    // option's full label.
                    <span className="ds-chip" title={label(part.name)}>
                      <span aria-hidden="true">{short}</span>
                      <span className="visually-hidden">{label(part.name)}</span>
                    </span>
                  ) : (
                    <span
                      className={
                        part.type === "value" && part.mono ? "ds-chip ds-chip--mono" : "ds-chip"
                      }
                    >
                      {part.type === "value"
                        ? part.text
                        : part.type === "secret"
                          ? t("datasources.section.secretSet", { name: label(part.name) })
                          : label(part.name)}
                    </span>
                  )}
                </Fragment>
              );
            })}
            {summary.length > shown.length ? " " : null}
            {summary.length > shown.length ? (
              <span className="ds-chip">
                {t("datasources.section.more", { count: summary.length - shown.length })}
              </span>
            ) : null}
          </>
        )
      }
      titleEnd={
        locked ? (
          <span className="ds-chip ds-chip--locked">
            <Icon name="lock" />
            {t("datasources.section.locked")}
          </span>
        ) : undefined
      }
    >
      {children}
    </DisclosureSection>
  );
}

/** Why a connection string cannot be read, in the UI's language; undefined when it can. */
function connStringProblem(t: Translate, kind: DatasourceKind, text: string): string | undefined {
  if (text.trim() === "") {
    return undefined;
  }
  const result = parseConnectionString(kind.kind, text, kind.settings);
  return result.ok
    ? undefined
    : t(`datasources.connString.error.${result.error}`, { detail: result.detail ?? "" });
}

/**
 * "Fields | Connection string" for the kinds whose settings a string expresses. In fields mode
 * the string is shown read-only below the fields (the password masked); in string mode a pasted
 * string fills the fields as it is typed, and an unknown part is said, not dropped.
 */
function ConnectionStringBlock({
  kind,
  values,
  text,
  onText,
  onTyped,
  stringMode,
  onMode,
  disabled,
  error,
  onError,
  onCutLogin,
  onParsed,
}: {
  kind: DatasourceKind;
  values: Readonly<Record<string, string | boolean>>;
  text: string;
  onText: (text: string) => void;
  /** Told when the person changes the text, readable or not. */
  onTyped: () => void;
  stringMode: boolean;
  onMode: (stringMode: boolean) => void;
  disabled: boolean;
  /** A string that cannot be read; the form refuses to save while one is shown. */
  error: string | undefined;
  onError: (error: string | undefined) => void;
  /** The login holds an unescaped character: nothing the string says can be trusted. */
  onCutLogin: () => void;
  /** `unchanged`: the string still holds the mask, so the password stays as it is. */
  onParsed: (
    values: Record<string, string | boolean>,
    password: string | undefined | "unchanged",
  ) => void;
}) {
  const { t } = useI18n();
  const pasted = useRef(false);
  function read(next: string) {
    const atOnce = pasted.current;
    pasted.current = false;
    onTyped();
    // Once the password moved to its field, the box shows only the mask.
    onText(atOnce ? masked(next) : next);
    onError(connStringProblem(t, kind, next));
    const result = parseConnectionString(kind.kind, next, kind.settings);
    if (!result.ok) {
      if (result.error === "password") {
        onCutLogin();
      }
      return;
    }
    const password = result.password === MASK ? "unchanged" : result.password;
    onParsed(result.values, password);
  }
  /** Masked when the password was read, or when it has to be entered again anyway. */
  function masked(next: string): string {
    const result = parseConnectionString(kind.kind, next, kind.settings);
    return result.ok || result.error === "password" ? maskPassword(next) : next;
  }
  /** A string typed by hand is masked once the box is left: until then it is still being typed. */
  function maskTyped() {
    onText(masked(text));
  }
  return (
    <div className="ds-connstring">
      {/* Its own cell: the control measures this cell to know when to stack. */}
      <div className="ds-connstring__mode">
        <SegmentedControl<"fields" | "string">
          label={t("datasources.connString.mode")}
          value={stringMode ? "string" : "fields"}
          disabled={disabled}
          options={[
            { value: "fields", label: t("datasources.connString.fields") },
            { value: "string", label: t("datasources.connString.string") },
          ]}
          onChange={(mode) => {
            if (mode === "fields") {
              // The fields hold the last string that could be read; the box is emptied.
              onText("");
              onError(undefined);
              onMode(false);
            } else {
              // Starts from the fields, without the password: it is never read back.
              onText(toConnectionString(kind.kind, values, kind.settings, undefined));
              onError(undefined);
              onMode(true);
            }
          }}
        />
      </div>
      {stringMode ? (
        <TextField
          label={t("datasources.connString.label")}
          hint={t("datasources.connString.hint")}
          value={text}
          onValueChange={read}
          onPaste={() => {
            pasted.current = true;
          }}
          onBlur={maskTyped}
          error={error}
          mono
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
        />
      ) : null}
    </div>
  );
}
/** The fields as a string, read-only below them, the password masked. */
function ConnectionStringPreview({
  kind,
  values,
  passwordSet,
}: {
  kind: DatasourceKind;
  values: Readonly<Record<string, string | boolean>>;
  passwordSet: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  return (
    <div className="ds-connstring__preview">
      <FieldLabel as="span" id={`${id}-label`}>
        {t("datasources.connString.asString")}
      </FieldLabel>
      {hasHost(kind.kind, values) ? (
        <output className="ds-connstring__value" aria-labelledby={`${id}-label`}>
          {toConnectionString(kind.kind, values, kind.settings, passwordSet ? MASK : undefined)}
        </output>
      ) : (
        <p className="ds-connstring__empty">{t("datasources.connString.noHost")}</p>
      )}
      <FieldHint>{t("datasources.connString.previewHint")}</FieldHint>
    </div>
  );
}

function SettingField({
  spec,
  kindName,
  value,
  error,
  onChange,
  disabled = false,
}: {
  spec: SettingSpec;
  kindName: string;
  value: string | boolean;
  error: string | undefined;
  onChange: (value: string | boolean) => void;
  disabled?: boolean;
}) {
  const { t, language } = useI18n();
  const id = useId();
  const errorId = `${id}-error`;
  if (spec.name === "networkProfile") {
    return (
      <NetworkProfileField
        kind={kindName}
        value={String(value)}
        error={error}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }
  const label = settingLabel(t, spec, language);
  const help = settingHelp(t, spec, language);
  const errorText =
    error === undefined ? null : (
      <FieldError id={errorId} announce={false}>
        {error}
      </FieldError>
    );

  if (spec.type === "bool") {
    return (
      <Checkbox
        id={id}
        label={label}
        error={error}
        checked={value === true}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
    );
  }
  if (spec.type === "select") {
    return (
      <Field id={id} label={label}>
        <Select
          value={String(value)}
          disabled={disabled}
          onChange={(next) => onChange(next)}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={error === undefined ? undefined : errorId}
        >
          {spec.required || spec.default !== undefined ? null : (
            <option value="">{t("datasources.form.serverDefault")}</option>
          )}
          {(spec.options ?? []).map((option) => (
            <option key={option} value={option}>
              {optionLabel(t, spec, option)}
            </option>
          ))}
        </Select>
        {help === undefined ? null : <Hint>{help}</Hint>}
        {errorText}
      </Field>
    );
  }
  const fullLabel = spec.required ? label : t("datasources.form.optional", { label });
  if (spec.type === "text") {
    return (
      <Field id={id} label={fullLabel}>
        <Textarea
          mono
          className="ds-textarea"
          rows={5}
          value={String(value)}
          disabled={disabled}
          spellCheck={false}
          onChange={(event) => onChange(event.currentTarget.value)}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={error === undefined ? undefined : errorId}
        />
        {errorText}
      </Field>
    );
  }
  return (
    <TextField
      label={fullLabel}
      value={String(value)}
      onValueChange={onChange}
      error={error}
      mono={spec.name === "path" || spec.name === "url"}
      hint={help}
      inputMode={spec.type === "number" ? "numeric" : undefined}
      autoComplete="off"
      spellCheck={false}
      disabled={disabled}
    />
  );
}

function SecretField({
  spec,
  state,
  stored,
  error,
  onChange,
}: {
  spec: SettingSpec;
  state: SecretState;
  stored: boolean;
  error: string | undefined;
  onChange: (state: SecretState) => void;
}) {
  const { t, language } = useI18n();
  const id = useId();
  const statusId = `${id}-status`;
  const label = settingLabel(t, spec, language);

  if (state.mode !== "set") {
    return (
      <Field id={id} label={label} readOnlyValue>
        <div className="ds-secret">
          <span className="ds-secret__status" id={statusId}>
            {state.mode === "keep" ? t("datasources.secret.set") : t("datasources.secret.removed")}
          </span>
          <Button
            aria-invalid={error === undefined ? undefined : true}
            aria-describedby={`${id}-label ${statusId}`}
            onClick={() => onChange({ mode: "set", value: "" })}
          >
            {t("datasources.secret.change")}
          </Button>
          {state.mode === "keep" ? (
            <Button
              variant="ghost"
              aria-describedby={`${id}-label`}
              onClick={() => onChange({ mode: "remove" })}
            >
              {t("datasources.secret.remove")}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => onChange({ mode: "keep" })}>
              {t("datasources.secret.keep")}
            </Button>
          )}
        </div>
        {error === undefined ? null : <FieldError announce={false}>{error}</FieldError>}
      </Field>
    );
  }
  return (
    <div className="ds-secret-input">
      <TextField
        type="password"
        label={spec.required ? label : t("datasources.form.optional", { label })}
        hint={
          settingHelp(t, spec, language) ??
          (stored ? t("datasources.secret.replaceHint") : t("datasources.secret.hint"))
        }
        value={state.value}
        onValueChange={(value) => onChange({ mode: "set", value })}
        error={error}
        autoComplete="new-password"
      />
      {stored ? (
        <Button variant="ghost" onClick={() => onChange({ mode: "keep" })}>
          {t("datasources.secret.keep")}
        </Button>
      ) : null}
    </div>
  );
}
