import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { Button, buttonClass } from "../../components/Button";
import { FieldHint } from "../../components/Field";
import { FormAlert } from "../../components/FormAlert";
import { Icon } from "../../components/Icon";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { zoneOption } from "../../lib/timeSettings";
import { showErrorToast, showToast } from "../../lib/toasts";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { useCurrentOrg, useOrgPermissions } from "../../org/useOrg";
import { useLeaveGuard } from "../../shell/useLeaveGuard";
import { AiGate } from "../ai/AiGate";
import { AiAccessSection } from "../ai/source/AiAccessSection";
import { AlertingSourceSection } from "../alerting/AlertingSourceSection";
import { mayManageAccess } from "../dashboards/accessIntegration";
import { ConfirmDialog } from "../dashboards/ui/Dialog";
import { errorMessage } from "../dashboards/ui/errors";
import { openWithSource } from "../explore/lastSource";
import { isLocked, ManagedBadge, useManaged } from "../provisioning/Managed";
import {
  checkHealth,
  conflictingDatasource,
  DATASOURCES_KEY,
  type Datasource,
  datasourceQuery,
  deleteDatasource,
  type Health,
  kindsQuery,
  restoreDatasource,
  setDefaultDatasource,
  sourceAccess,
  testDatasource,
  updateDatasource,
} from "./api";
import { AccessSection, SHAPE_TEXT, yourAccess } from "./DataSourceDrawer";
import {
  type Conflict,
  ConflictDialog,
  type FormOutput,
  HealthResult,
  HealthWarnings,
  type SaveRequest,
  SettingsForm,
  sameTarget,
  UntestedNote,
} from "./DataSourceForm";
import { carriedKey, type Typed } from "./formFields";
import { KindMark, kindSummary } from "./kindMarks";
import { StatusLabel } from "./StatusLabel";
import { forgetHealth, type HealthEntry, healthQuery, statusOf } from "./sourceStatus";
import "./datasources.css";
import { Checkbox } from "../../components/Checkbox";
import { isMissing } from "../../lib/loadFailure";
import { dateTimeFormat } from "../../lib/regionalFormat";

const editRoute = getRouteApi("/_app/data-sources/$datasourceId");

/** Data sources, then the source's name once it is loaded (the page reads the same query). */
function EditCrumbs({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const { datasourceId } = editRoute.useParams();
  const source = useQuery(datasourceQuery(orgId, datasourceId));
  return (
    <Breadcrumbs
      crumbs={[
        { label: t("datasources.title"), link: { to: "/data-sources", search: {} } },
        { label: source.data?.name ?? t("datasources.edit.title") },
      ]}
    />
  );
}

/**
 * One data source after the blueprint: a header with its mark, name, status and last test and
 * the actions on the right (Test, Open in Explore, More); the settings in the add page's
 * sections; beside them what the source is and who has access; the trash at the bottom.
 */
export function EditDataSourcePage() {
  const { datasourceId } = editRoute.useParams();
  useDocumentTitle("datasources.edit.title");
  const org = useCurrentOrg();
  // A grant on this source can allow editing without the org-wide permission, so the server
  // decides: it answers 404 for a source the caller may not see and 403 for a change they may
  // not make.
  return (
    <>
      {org === undefined ? null : <EditCrumbs orgId={org.id} />}
      <div className="page">
        {/* One form per source: another one opened from the search starts with its own settings,
            tests and unsaved changes. */}
        {org === undefined ? null : <EditDataSource key={datasourceId} orgId={org.id} />}
      </div>
    </>
  );
}

/** Whether a form's output changes nothing a test depends on: its test is the saved source's. */
function testsSaved(output: FormOutput): boolean {
  return output.settings === undefined && Object.keys(output.secrets).length === 0;
}

function EditDataSource({ orgId }: { orgId: string }) {
  const { t, dateLocale, timeZone } = useI18n();
  const { datasourceId } = editRoute.useParams();
  const permissions = useOrgPermissions();
  // A source a provisioning set manages is changed through its file, unless unlocked.
  const managed = useManaged("datasource", datasourceId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const ids = useId();
  const source = useQuery(datasourceQuery(orgId, datasourceId));
  const kinds = useQuery(kindsQuery(orgId));
  // A test run just before (on the list) shows at once.
  const [health, setHealth] = useState<Health | null>(
    () => queryClient.getQueryData(healthQuery(orgId, datasourceId).queryKey) ?? null,
  );
  const [testedAt, setTestedAt] = useState<number>(() =>
    health === null
      ? 0
      : (queryClient.getQueryState(healthQuery(orgId, datasourceId).queryKey)?.dataUpdatedAt ?? 0),
  );
  // Something was typed since the saved source was last tested here: its result stays in the
  // header, but says nothing about what the form holds now.
  const [editedSince, setEditedSince] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Bumped after a save so the form starts again from what the server stored.
  const [formKey, setFormKey] = useState(0);
  // The source the form started from. Saves and deletes send its `updatedAt`, so a change
  // someone else saved in the meantime is never overwritten without being shown. A background
  // refetch does not move it: the form still shows what it started from.
  const [base, setBase] = useState<Datasource | undefined>(undefined);
  if (base === undefined && source.data !== undefined) {
    setBase(source.data);
  }
  // Counts what was stored from here: the answer to a test of an older state says nothing now.
  const version = useRef(0);
  // Typed on the add page while this source was being added.
  const [carried, setCarried] = useState(() =>
    queryClient.getQueryData<Typed>(carriedKey(orgId, datasourceId)),
  );
  useEffect(() => {
    queryClient.removeQueries({ queryKey: carriedKey(orgId, datasourceId), exact: true });
  }, [queryClient, orgId, datasourceId]);
  // A save or delete the server refused because the source changed since the form started.
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [dirty, setDirty] = useState(false);
  const leave = useLeaveGuard(dirty, t("datasources.edit.leaveText"));

  /** Takes over what the server stored; what was typed since in the form stays. */
  function follow(stored: Datasource) {
    queryClient.setQueryData(datasourceQuery(orgId, datasourceId).queryKey, stored);
    setBase(stored);
    // What came from the add page is in the form by now, and is not put in again.
    setCarried(undefined);
  }

  /** The settings are others now: no test of the old ones counts, a running one's neither. */
  function dropTests() {
    version.current += 1;
    forgetHealth(queryClient, orgId, datasourceId);
    setHealth(null);
    setTestedAt(0);
    test.reset();
    testForm.reset();
  }

  /** Starts the form again from `stored`, dropping what was typed. */
  function startFrom(stored: Datasource) {
    follow(stored);
    setFormKey((key) => key + 1);
    setEditedSince(false);
  }

  const save = useMutation({
    mutationFn: async ({ output, expected }: SaveRequest) => {
      // A passing test of exactly what is saved now counts as the source's latest test: the
      // stored source is tested again, so the server keeps the result for the list and the page.
      const tested = testForm.data?.ok === true && sameTarget(testForm.variables?.output, output);
      let saved = await updateDatasource(orgId, datasourceId, {
        name: output.name,
        secrets: output.secrets,
        ...(output.settings === undefined ? {} : { settings: output.settings }),
        ...(expected === undefined ? {} : { expectedUpdatedAt: expected }),
      });
      const defaultChanged =
        output.isDefault !== undefined && output.isDefault !== (saved.isDefault === true);
      if (defaultChanged && output.isDefault !== undefined) {
        saved = await setDefaultDatasource(orgId, datasourceId, output.isDefault).catch(
          (error: unknown) => {
            showErrorToast(errorMessage(t, error));
            return saved;
          },
        );
      }
      const retested = tested ? await checkHealth(orgId, datasourceId).catch(() => null) : null;
      return { saved, retested, defaultChanged };
    },
    onSuccess: ({ saved, retested, defaultChanged }, { typed }) => {
      // The last test was of the old settings, unless the one just run checked the saved ones.
      dropTests();
      if (retested !== null) {
        setHealth(retested);
        setTestedAt(Date.now());
        queryClient.setQueryData(healthQuery(orgId, datasourceId).queryKey, retested);
      }
      // A new default changes the source that was the default before, too: every list again.
      void queryClient.invalidateQueries({
        queryKey: [DATASOURCES_KEY, orgId],
        exact: !defaultChanged,
      });
      // What was typed while the save ran is in the form only: it stays, as unsaved.
      if (typed() === null) {
        startFrom(saved);
      } else {
        follow(saved);
      }
      if (retested !== null) {
        // The stored source now carries the test as `lastTest`.
        void queryClient.invalidateQueries({
          queryKey: datasourceQuery(orgId, datasourceId).queryKey,
          exact: true,
        });
      }
    },
    onError: (error, { output, typed }) => {
      const stored = conflictingDatasource(error);
      if (stored !== null) {
        setConflict({ stored, retry: { kind: "save", output, typed } });
      }
    },
  });
  const submit = (output: FormOutput, typed: () => Typed | null) =>
    save.mutate({ output, typed, expected: base?.updatedAt });
  // The test of the saved source; the server keeps its result for the list.
  const test = useMutation({
    mutationFn: (_version: number) => checkHealth(orgId, datasourceId),
    onMutate: () => {
      setHealth(null);
      setEditedSince(false);
      testForm.reset();
    },
    onSuccess: (result, tested) => {
      if (tested !== version.current) {
        return;
      }
      setHealth(result);
      setTestedAt(Date.now());
      // The list shows the same result; the server kept it as the source's last test.
      queryClient.setQueryData(healthQuery(orgId, datasourceId).queryKey, result);
      void queryClient.invalidateQueries({
        queryKey: datasourceQuery(orgId, datasourceId).queryKey,
        exact: true,
      });
    },
    onError: (_, tested) => {
      if (tested === version.current) {
        setTestedAt(Date.now());
      }
    },
  });
  // A test of what the form holds: nothing is saved, and a result for unsaved changes stays out of
  // the header and the list. While nothing is changed the form's button tests the saved source
  // (`test`), except for who may change it but not query it, whom that test refuses.
  const testForm = useMutation({
    mutationFn: ({ output }: { output: FormOutput; version: number }) =>
      testDatasource(orgId, {
        kind: source.data?.kind ?? "",
        datasourceId,
        settings: output.settings,
        secrets: output.secrets,
      }),
    onMutate: () => {
      setEditedSince(false);
      test.reset();
    },
    onSuccess: (result, { output, version: tested }) => {
      if (testsSaved(output) && tested === version.current) {
        setHealth(result);
        setTestedAt(Date.now());
        queryClient.setQueryData(healthQuery(orgId, datasourceId).queryKey, result);
      }
    },
  });
  // The last test of unsaved changes, read from the test itself: an edit resets it, so the late
  // answer to a test of older settings never shows below the new ones.
  const draft =
    testForm.data !== undefined && !testsSaved(testForm.variables.output) ? testForm.data : null;
  const remove = useMutation({
    mutationFn: (expected: number | undefined) => deleteDatasource(orgId, datasourceId, expected),
    onError: (error) => {
      const stored = conflictingDatasource(error);
      if (stored !== null) {
        remove.reset();
        setConfirmDelete(false);
        setConflict({ stored, retry: { kind: "delete" } });
      }
    },
    onSuccess: async () => {
      forgetHealth(queryClient, orgId, datasourceId);
      // The deleted source's own queries (this page, its schema) would only answer 404 now:
      // they are dropped after leaving the page instead of being loaded again.
      const ofThisSource = (query: { queryKey: readonly unknown[] }) =>
        query.queryKey.includes(datasourceId);
      await queryClient.invalidateQueries({
        queryKey: [DATASOURCES_KEY, orgId],
        predicate: (query) => !ofThisSource(query),
      });
      showToast({
        message: t("datasources.deleted"),
        undo: () => {
          restoreDatasource(orgId, datasourceId).then(
            () => {
              forgetHealth(queryClient, orgId, datasourceId);
              return queryClient.invalidateQueries({ queryKey: [DATASOURCES_KEY, orgId] });
            },
            (error: unknown) => showErrorToast(errorMessage(t, error)),
          );
        },
      });
      // Moved to the trash on purpose: what was typed goes with it.
      leave.release();
      await navigate({ to: "/data-sources", search: {} });
      queryClient.removeQueries({ queryKey: [DATASOURCES_KEY, orgId], predicate: ofThisSource });
    },
  });

  if (source.isPending || kinds.isPending) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  // What was read once stays when reading it again fails: the form may hold something typed. Only
  // the server's word that the source is gone or closed to the person takes it away.
  if (source.data === undefined || kinds.data === undefined || isMissing(source.error)) {
    return <FormAlert>{errorMessage(t, source.error ?? kinds.error)}</FormAlert>;
  }
  const kind = kinds.data.find((k) => k.kind === source.data.kind);
  if (kind === undefined) {
    return <FormAlert>{t("datasources.form.unknownKind")}</FormAlert>;
  }
  // The source's own rights (grants included), else the org role. Testing needs query, which
  // admins hold with the built-in roles; a custom role may allow changing without querying.
  const own = sourceAccess(source.data.access, permissions);
  // Managed by files: the settings are read-only here; testing and the AI access stay.
  const access = isLocked(managed) ? { ...own, write: false, changeTarget: false } : own;
  const canTest = access.query;
  // Where the source connects needs `changeTarget`: the org-wide write or an admin grant.
  const targetLocked = !access.changeTarget;
  const canManage = mayManageAccess("datasource", access.permissions, permissions);
  const timeFormat = dateTimeFormat(dateLocale, {
    timeStyle: "short",
    ...zoneOption(timeZone),
  });
  const dateFormat = dateTimeFormat(dateLocale, {
    dateStyle: "medium",
    ...zoneOption(timeZone),
  });
  // The warnings of the newest test of the saved source: this session's, or the server's kept one.
  const stored = source.data.lastTest;
  const fresh = health !== null && (stored === undefined || testedAt >= stored.testedAt);
  const savedWarnings = fresh
    ? health.ok
      ? (health.warnings ?? [])
      : []
    : stored?.ok === true
      ? stored.warnings
      : [];
  const entry: HealthEntry | undefined =
    health === null && test.error === null && !test.isPending
      ? undefined
      : {
          health: health ?? undefined,
          error: test.error,
          pending: test.isPending,
          at: testedAt,
        };
  const status = statusOf(entry);
  // Below the form: the saved source's test only while it is about what the form holds.
  const formHealth = editedSince ? null : health;

  const more: ToolbarMenuEntry[] = [];
  if (permissions.has("datasources:write")) {
    more.push({
      key: "duplicate",
      label: t("datasources.edit.duplicate"),
      icon: "copy",
      onSelect: () =>
        void navigate({
          to: "/data-sources/new",
          search: { kind: source.data.kind, from: datasourceId },
        }),
    });
  }
  if (access.write) {
    more.push({
      key: "trash",
      label: t("datasources.edit.trash"),
      icon: "trash",
      danger: true,
      onSelect: () => setConfirmDelete(true),
    });
  }

  return (
    <div className="ds-edit">
      <header className="ds-edit__header">
        <KindMark kind={kind.kind} />
        <div className="ds-edit__identity">
          <h1 className="ds-edit__name">{source.data.name}</h1>
          <p className="ds-edit__meta">
            <StatusLabel status={status} latencyMs={health?.latencyMs} />
            {testedAt > 0 && !test.isPending ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{t("datasources.edit.testedAt", { time: timeFormat.format(testedAt) })}</span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>{kind.name}</span>
          </p>
          <ManagedBadge record={managed} name={source.data.name} />
          {/* The default is an organization setting outside the files: it stays changeable on a
              source the files manage, while its settings are read-only. */}
          {isLocked(managed) && own.write ? (
            <ManagedDefault orgId={orgId} source={source.data} />
          ) : null}
        </div>
        <div className="ds-edit__actions">
          {/* Where a page header has its "...": framed, before the other actions. */}
          {more.length === 0 ? null : (
            <ToolbarMenu label={t("datasources.edit.more")} icon="more" framed entries={more} />
          )}
          {/* Who may change the source tests at the foot of its form, once on the page. */}
          {canTest && !access.write ? (
            <Button
              disabled={test.isPending || dirty}
              title={dirty ? t("datasources.edit.saveFirst") : undefined}
              aria-busy={test.isPending || undefined}
              onClick={() => test.mutate(version.current)}
            >
              <Icon name="refresh" />
              {test.isPending ? t("datasources.health.testing") : t("datasources.health.test")}
            </Button>
          ) : null}
          {access.query ? (
            <Link
              to="/explore"
              className={buttonClass({ variant: "secondary" })}
              onClick={() => openWithSource(datasourceId)}
            >
              <Icon name="explore" />
              {t("datasources.menu.explore")}
            </Link>
          ) : null}
        </div>
      </header>
      <div className="ds-edit__layout">
        <div className="ds-edit__main">
          {/* The saved source's last test found something to fix: it stays in view on the page,
              from this session's test or else the one the server kept, for everyone. */}
          <HealthWarnings warnings={savedWarnings} />
          <SettingsForm
            key={formKey}
            kind={kind}
            initial={base ?? source.data}
            carried={carried}
            busy={save.isPending}
            error={conflictingDatasource(save.error) === null ? save.error : null}
            submitLabel={t("datasources.form.save")}
            title={t("datasources.edit.settings")}
            subtitle={kindSummary(t, kind.kind) ?? undefined}
            onSubmit={submit}
            offerDefault={access.write}
            onDirtyChange={setDirty}
            readOnly={!access.write}
            targetLocked={targetLocked}
            // Exactly when the server allows it: the right to change this source.
            {...(access.write
              ? {
                  onTest: (output: FormOutput) =>
                    canTest && testsSaved(output)
                      ? test.mutate(version.current)
                      : testForm.mutate({ output, version: version.current }),
                }
              : {})}
            onEdited={() => {
              setEditedSince(true);
              testForm.reset();
            }}
            testing={test.isPending || testForm.isPending}
            certificate={(draft ?? formHealth)?.certificate}
            saved={save.isSuccess}
            status={
              <>
                {draft === null ? null : (
                  <FieldHint>{t("datasources.health.testingChanges")}</FieldHint>
                )}
                <HealthResult
                  health={draft ?? formHealth}
                  warnings={draft !== null}
                  error={testForm.error ?? (editedSince ? null : test.error)}
                  empty={canTest ? <UntestedNote /> : null}
                  play={test.isSuccess || testForm.isSuccess}
                />
              </>
            }
            cancel={
              <Link to="/data-sources" search={{}} className={buttonClass({ variant: "ghost" })}>
                {t("datasources.form.cancel")}
              </Link>
            }
          />
          {/* Only while AI is usable; with AI off the part is absent and what is set stays. */}
          <AiGate>
            <AiAccessSection
              orgId={orgId}
              datasourceId={datasourceId}
              kind={kind.kind}
              canWrite={own.write}
            />
          </AiGate>
          <AlertingSourceSection
            orgId={orgId}
            datasourceId={datasourceId}
            canWrite={access.write}
          />
          {access.write ? (
            <section className="ds-danger" aria-labelledby={`${ids}-danger`}>
              <div className="ds-danger__text">
                <h2 id={`${ids}-danger`}>{t("datasources.edit.danger")}</h2>
                <p>{t("datasources.edit.dangerText")}</p>
              </div>
              <Button className="ds-danger__button" onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" />
                {t("datasources.edit.trash")}
              </Button>
            </section>
          ) : null}
        </div>
        <aside className="ds-edit__side" aria-labelledby={`${ids}-about`}>
          <section className="ds-side">
            <h2 id={`${ids}-about`} className="ds-side__title">
              {t("datasources.edit.about")}
            </h2>
            <dl className="ds-facts">
              <div>
                <dt>{t("datasources.drawer.shapes")}</dt>
                <dd>{kind.shapes.map((shape) => t(SHAPE_TEXT[shape])).join(", ")}</dd>
              </div>
              {source.data.createdAt === undefined ? null : (
                <div>
                  <dt>{t("datasources.column.created")}</dt>
                  <dd>{dateFormat.format(source.data.createdAt)}</dd>
                </div>
              )}
              <div>
                <dt>{t("datasources.drawer.yourAccess")}</dt>
                <dd>{t(yourAccess(access))}</dd>
              </div>
            </dl>
          </section>
          {canManage ? (
            <section className="ds-side">
              <AccessSection orgId={orgId} source={source.data} titled />
            </section>
          ) : null}
          <p className="ds-drawer__note">
            <Icon name="shieldCheck" />
            <span>{t("datasources.drawer.note")}</span>
          </p>
        </aside>
      </div>
      {confirmDelete ? (
        <ConfirmDialog
          title={t("datasources.delete.title")}
          confirmLabel={t("datasources.delete.confirm")}
          onCancel={() => {
            remove.reset();
            setConfirmDelete(false);
          }}
          onConfirm={() => remove.mutate(base?.updatedAt)}
          busy={remove.isPending}
          error={remove.isError ? errorMessage(t, remove.error) : undefined}
        >
          {t("datasources.delete.text", { name: source.data.name })}
        </ConfirmDialog>
      ) : null}
      {conflict === null ? null : (
        <ConflictDialog
          conflict={conflict}
          onClose={() => setConflict(null)}
          onLoadStored={() => {
            save.reset();
            dropTests();
            startFrom(conflict.stored);
            setConflict(null);
          }}
          onOverwrite={() => {
            const { stored, retry } = conflict;
            setConflict(null);
            if (retry.kind === "save") {
              // Sent again over the stored source: the server checks the change against it, so
              // a target someone else moved still asks for its secrets again.
              save.mutate({
                output: retry.output,
                typed: retry.typed,
                expected: stored.updatedAt,
              });
            } else {
              remove.mutate(stored.updatedAt);
            }
          }}
        />
      )}
      {leave.dialog}
    </div>
  );
}

/**
 * "Default data source" on a source the files manage: an organization setting outside the files,
 * applied at once, while the source's own settings stay read-only.
 */
function ManagedDefault({ orgId, source }: { orgId: string; source: Datasource }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (isDefault: boolean) => setDefaultDatasource(orgId, source.id, isDefault),
    onSuccess: (saved, isDefault) => {
      queryClient.setQueryData(datasourceQuery(orgId, source.id).queryKey, saved);
      void queryClient.invalidateQueries({ queryKey: [DATASOURCES_KEY, orgId] });
      showToast({
        message: isDefault
          ? t("datasources.default.set", { name: source.name })
          : t("datasources.default.unset", { name: source.name }),
      });
    },
    onError: (error) => showErrorToast(errorMessage(t, error)),
  });
  return (
    <Checkbox
      label={t("datasources.default.field")}
      description={t("datasources.default.managedHint")}
      checked={source.isDefault === true}
      disabled={change.isPending}
      onChange={(event) => change.mutate(event.currentTarget.checked)}
    />
  );
}
