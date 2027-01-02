import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { isApiError } from "../../api/client";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Checkbox } from "../../components/Checkbox";
import { EmptyState } from "../../components/EmptyState";
import { Field, FieldError, Input } from "../../components/Field";
import { FigureTile, FigureTiles } from "../../components/FigureTile";
import { FormCard } from "../../components/FormCard";
import { Hint } from "../../components/Hint";
import { Notice } from "../../components/Notice";
import { Radio, RadioGroup } from "../../components/Radio";
import { SettingCard } from "../../components/SettingRow";
import { STACK_ROLES } from "../../components/stackTable";
import { hasMessage, type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { formatBytes } from "../../lib/bytes";
import { awaitsFirstAnswer } from "../../lib/firstAnswer";
import { forgetsTyped } from "../../lib/forgetsTyped";
import { keepTyped } from "../../lib/keepTyped";
import { unsavedText, useLeaveGuard } from "../../shell/useLeaveGuard";
import { adminKeys } from "../admin/api";
import { ConfirmDialog } from "../admin/components/Dialog";
import { formatDateTime } from "../admin/components/format";
import { Notice as ToastNotice, useNotice } from "../admin/components/Notice";
import { LoadState } from "../admin/components/Section";
import { errorText } from "../admin/errors";
import { errorReason, reasonText } from "../datasources/reasons";
import {
  type BackupField,
  type BackupRun,
  type BackupsView,
  type BackupTarget,
  backupRunsKey,
  backupsKey,
  getBackups,
  listBackupRuns,
  runBackup,
  saveBackupTarget,
  testBackupTarget,
} from "./backupsApi";
import { SectionActions } from "./SectionActions";
import { PlainRow, RowsConflict, useServerRows } from "./serverRows";
import "../dashboards/ui/shared.css";

/**
 * Verwaltung > Sicherungen (board Settings075.dc.html, frames 6 and 7): Kalzit backs up its own
 * database and the files a restore needs. Schedule, retention and encryption apply at once, with
 * undo; the target is a form of its own with a connection test and one explicit Save. Restoring
 * is done on the command line only, so the page links the guide.
 */
export function BackupsSection() {
  const view = useQuery({ queryKey: backupsKey, queryFn: getBackups });
  if (view.data === undefined) {
    return <LoadState error={view.error} onRetry={() => void view.refetch()} />;
  }
  return <Backups view={view.data} />;
}

/** A backup reason (`backup.bucket_not_found`) in the area's words, if it has any. */
function backupReason(t: Translate, reason: string | undefined): string | undefined {
  const key = `serverAdmin.backup.reason.${(reason ?? "").replace(/^backup\./, "")}`;
  return hasMessage(key) ? t(key) : undefined;
}

function failureText(t: Translate, error: unknown): string {
  const reason = errorReason(error);
  return (
    backupReason(t, reason?.reason) ??
    (reason === undefined ? undefined : reasonText(t, reason)) ??
    errorText(t, error)
  );
}

/** A run's reason in the UI's words, with the server's detail when it gave one. */
function runProblem(t: Translate, run: BackupRun): string {
  const text =
    run.reason === null ? null : (backupReason(t, run.reason) ?? run.detail ?? run.reason);
  return [text, text === run.detail ? null : run.detail].filter((part) => part !== null).join(" ");
}

function seconds(run: BackupRun, language: string): string {
  if (run.finishedAt === null) return "–";
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: "second",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round((run.finishedAt - run.startedAt) / 1000)));
}

const targetLabel = (target: BackupTarget): string =>
  target.kind === "local" ? target.path : `S3: ${target.bucket}`;

/** Where an S3 target lies: its endpoint, region and prefix on one line. */
const s3Place = (target: Extract<BackupTarget, { kind: "s3" }>): string =>
  [target.endpoint, target.region, target.prefix].filter((part) => part !== "").join(" · ");

function Backups({ view }: { view: BackupsView }) {
  const { dateLocale, t, language, timeZone } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const { settings, changes, byKey } = useServerRows();
  const runs = useQuery({ queryKey: backupRunsKey, queryFn: listBackupRuns });
  const [editing, setEditing] = useState(false);
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: backupsKey });
  };
  const now = useMutation({
    mutationFn: runBackup,
    onSuccess: async (run) => {
      await refresh();
      if (run?.status === "failed") {
        notice.showError(runProblem(t, run));
      } else {
        notice.show({ message: t("serverAdmin.backup.done") });
      }
    },
    onError: (error) => notice.showError(failureText(t, error)),
  });
  // The schedule's facts follow the settings: a change of the interval moves the next run.
  const settingsAt = settings.dataUpdatedAt;
  const [seenAt, setSeenAt] = useState(settingsAt);
  if (seenAt !== settingsAt) {
    setSeenAt(settingsAt);
    void queryClient.invalidateQueries({ queryKey: backupsKey, exact: true });
  }
  // The settings stand above the runs: the page is drawn once, with both in their places.
  if (awaitsFirstAnswer(settings)) {
    return <LoadState error={null} onRetry={() => void settings.refetch()} />;
  }
  const last = view.lastRun;
  const { target, schedule } = view;
  return (
    <div className="s75-wrap">
      <SectionActions
        frequent={
          target === null || editing
            ? undefined
            : [
                {
                  key: "target",
                  label: t("serverAdmin.backup.edit"),
                  icon: "edit",
                  onSelect: () => setEditing(true),
                },
              ]
        }
      >
        {/* One filled button per view: while the target is set up or edited, that is its own. */}
        <Button
          variant={target === null || editing ? "secondary" : "primary"}
          disabled={target === null || now.isPending}
          onClick={() => now.mutate()}
        >
          {now.isPending ? t("serverAdmin.backup.running") : t("admin.updates.backups.now")}
        </Button>
      </SectionActions>
      <ToastNotice notice={notice.notice} onDismiss={notice.clear} />
      <FigureTiles>
        <FigureTile
          small
          label={t("serverAdmin.backup.last")}
          value={last === null ? "–" : formatDateTime(last.startedAt, dateLocale, timeZone)}
          note={
            last === null ? undefined : last.status === "failed" ? (
              <span className="s75-danger">{runProblem(t, last)}</span>
            ) : last.status === "running" ? (
              t("serverAdmin.backup.running")
            ) : (
              [
                t("admin.updates.history.installed"),
                last.sizeBytes === null ? null : formatBytes(last.sizeBytes, language),
                seconds(last, language),
              ]
                .filter((part) => part !== null)
                .join(" · ")
            )
          }
        />
        <FigureTile
          small
          label={t("serverAdmin.backup.next")}
          value={
            schedule.enabled && schedule.nextRunAt !== null && target !== null
              ? formatDateTime(schedule.nextRunAt, dateLocale, timeZone)
              : t("settings.off")
          }
          note={t("serverAdmin.backup.every", { hours: schedule.intervalHours })}
        />
        <FigureTile
          small
          label={t("serverAdmin.backup.target")}
          value={target === null ? "–" : targetLabel(target)}
          note={
            target === null
              ? t("serverAdmin.backup.noTarget")
              : target.kind === "s3"
                ? s3Place(target)
                : t("serverAdmin.backup.local")
          }
        />
      </FigureTiles>
      {editing ? (
        <TargetForm
          view={view}
          onClose={() => setEditing(false)}
          onSaved={async (message) => {
            setEditing(false);
            await refresh();
            notice.show({ message });
          }}
        />
      ) : target === null ? (
        <Card padded>
          <EmptyState
            icon="folder"
            title={t("serverAdmin.backup.noTarget")}
            actions={
              <Button variant="primary" onClick={() => setEditing(true)}>
                {t("serverAdmin.backup.setUp")}
              </Button>
            }
          >
            {t("serverAdmin.backup.noTargetText")}
          </EmptyState>
        </Card>
      ) : null}
      {settings.data === undefined ? null : (
        <SettingCard>
          <PlainRow setting={byKey.get("backups.schedule_enabled")} changes={changes} />
          <PlainRow setting={byKey.get("backups.interval_hours")} changes={changes} />
          <PlainRow setting={byKey.get("backups.keep_count")} changes={changes} />
          <PlainRow
            setting={byKey.get("backups.encrypt")}
            changes={changes}
            note={t("serverAdmin.backup.keyNote")}
          />
          <PlainRow setting={byKey.get("backups.allowed_dirs")} changes={changes} />
          <RowsConflict changes={changes} />
        </SettingCard>
      )}
      {view.databaseIncluded ? null : <Notice>{t("serverAdmin.backup.postgres")}</Notice>}
      <Card aria-labelledby="backup-runs">
        <div className="s75-card-head">
          <h3 className="s75-title" id="backup-runs">
            {t("serverAdmin.backup.runs")}
          </h3>
        </div>
        {runs.data === undefined ? (
          runs.isError ? (
            <LoadState error={runs.error} onRetry={() => void runs.refetch()} />
          ) : (
            <p className="s75-empty">{t("common.loading")}</p>
          )
        ) : runs.data.length === 0 ? (
          <p className="s75-empty">{t("serverAdmin.backup.noRuns")}</p>
        ) : (
          // The list table of the app: numbers at the right edge, one block per run on a phone.
          <div className="s75-runs__frame">
            <table
              className="data-table data-table--stack s75-runs"
              aria-labelledby="backup-runs"
              {...STACK_ROLES.table}
            >
              <thead {...STACK_ROLES.rowgroup}>
                <tr {...STACK_ROLES.row}>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("annotations.time")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("admin.updates.history.kind")}
                  </th>
                  <th scope="col" className="s75-num" {...STACK_ROLES.columnheader}>
                    {t("serverAdmin.backup.size")}
                  </th>
                  <th scope="col" className="s75-num" {...STACK_ROLES.columnheader}>
                    {t("admin.updates.history.duration")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("admin.updates.history.result")}
                  </th>
                </tr>
              </thead>
              <tbody {...STACK_ROLES.rowgroup}>
                {runs.data.map((run) => (
                  <tr key={run.id} {...STACK_ROLES.row}>
                    <td className="s75-runs__time" {...STACK_ROLES.cell}>
                      {formatDateTime(run.startedAt, dateLocale, timeZone)}
                    </td>
                    <td data-label={t("admin.updates.history.kind")} {...STACK_ROLES.cell}>
                      {t(`serverAdmin.backup.kind.${run.kind}`)}
                      <span className="data-table__muted">
                        {" · "}
                        {run.targetKind === "s3" ? "S3" : t("serverAdmin.backup.local")}
                      </span>
                    </td>
                    <td
                      className="s75-num"
                      data-label={t("serverAdmin.backup.size")}
                      {...STACK_ROLES.cell}
                    >
                      {run.sizeBytes === null ? "–" : formatBytes(run.sizeBytes, language)}
                    </td>
                    <td
                      className="s75-num"
                      data-label={t("admin.updates.history.duration")}
                      {...STACK_ROLES.cell}
                    >
                      {seconds(run, language)}
                    </td>
                    <td data-label={t("admin.updates.history.result")} {...STACK_ROLES.cell}>
                      {run.status === "failed" ? (
                        <>
                          <span className="s75-danger">{t("alerting.state.error")}</span>
                          <span className="s75-runs__sub">{runProblem(t, run)}</span>
                        </>
                      ) : run.status === "running" ? (
                        t("serverAdmin.backup.running")
                      ) : (
                        <>
                          {t("admin.updates.history.installed")}
                          {run.detail === null ? null : (
                            <span className="s75-runs__sub">{run.detail}</span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

interface Draft {
  kind: "local" | "s3";
  path: string;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  pathStyle: boolean;
  accessKeyId: string;
  /** Empty keeps the stored secret (same store, bucket and key id). */
  secret: string;
}

function toDraft(target: BackupTarget | null): Draft {
  const s3 = target?.kind === "s3" ? target : undefined;
  return {
    kind: target?.kind ?? "local",
    path: target?.kind === "local" ? target.path : "",
    endpoint: s3?.endpoint ?? "",
    region: s3?.region ?? "",
    bucket: s3?.bucket ?? "",
    prefix: s3?.prefix ?? "",
    pathStyle: s3?.pathStyle ?? false,
    accessKeyId: s3?.accessKeyId ?? "",
    secret: "",
  };
}

function fromDraft(draft: Draft): BackupTarget {
  return draft.kind === "local"
    ? { kind: "local", path: draft.path.trim() }
    : {
        kind: "s3",
        endpoint: draft.endpoint.trim(),
        region: draft.region.trim(),
        bucket: draft.bucket.trim(),
        prefix: draft.prefix.trim(),
        pathStyle: draft.pathStyle,
        accessKeyId: draft.accessKeyId.trim(),
      };
}

const FIELDS: readonly BackupField[] = [
  "path",
  "endpoint",
  "region",
  "bucket",
  "prefix",
  "accessKeyId",
  "secretAccessKey",
];

const S3_FIELDS: readonly {
  field: Exclude<BackupField, "path" | "secretAccessKey">;
  title: MessageKey;
  placeholder: string;
}[] = [
  {
    field: "endpoint",
    title: "admin.serviceAccounts.scimEndpoint",
    placeholder: "https://s3.example.com",
  },
  { field: "region", title: "serverAdmin.backup.region", placeholder: "us-east-1" },
  { field: "bucket", title: "serverAdmin.backup.bucket", placeholder: "kalzit-backups" },
  { field: "prefix", title: "serverAdmin.backup.prefix", placeholder: "prod/" },
  { field: "accessKeyId", title: "serverAdmin.backup.keyId", placeholder: "" },
];

/**
 * The target's form (frame 7): a local folder or an S3-compatible store. "Test" checks the
 * values as typed; Save is offered once exactly these values passed the test, and a refusal
 * stands at the field that caused it, which then takes the focus.
 */
function TargetForm({
  view,
  onClose,
  onSaved,
}: {
  view: BackupsView;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  // The button that opened the form is gone with it: the focus goes on to the form's first field.
  useEffect(() => {
    const form = formRef.current;
    (
      form?.querySelector<HTMLElement>('input[type="radio"]:checked') ??
      form?.querySelector<HTMLElement>("input:not(:disabled), select, textarea")
    )?.focus();
  }, []);
  const [draft, setDraft] = useState(() => toDraft(view.target));
  const [problem, setProblem] = useState<{
    field: BackupField | undefined;
    text: string;
    /** Someone else saved in between: no test failed. */
    conflict?: boolean;
  } | null>(null);
  const [removing, setRemoving] = useState(false);
  /** The values the last passed test ran with. */
  const [passed, setPassed] = useState<string | null>(null);
  const [seen, setSeen] = useState(view);
  const signature = JSON.stringify(draft);
  const stored = toDraft(view.target);
  const changes = (Object.keys(stored) as (keyof Draft)[]).filter(
    (field) => draft[field] !== stored[field],
  ).length;
  const leave = useLeaveGuard(changes > 0, unsavedText(t, changes));
  const secret = draft.secret === "" ? undefined : draft.secret;
  const fail = (error: unknown, removes = false) => {
    if (isApiError(error, "version_conflict")) {
      setPassed(null);
      setProblem({
        field: undefined,
        text: t(removes ? "serverAdmin.backup.removeConflict" : "serverAdmin.backup.conflict"),
        conflict: true,
      });
      // With the version the next save needs; the form takes the new values over when it is there.
      void queryClient.invalidateQueries({ queryKey: backupsKey });
      return;
    }
    const field = isApiError(error) ? FIELDS.find((name) => name === error.field) : undefined;
    setProblem({ field, text: failureText(t, error) });
    setPassed(null);
    // The first field with an error takes the focus.
    requestAnimationFrame(() =>
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );
  };
  // The test names the values it ran with: a change while it runs is not what passed.
  const test = useMutation({
    mutationFn: (_tested: string) =>
      testBackupTarget(fromDraft(draft), draft.kind === "s3" ? secret : undefined),
    ...forgetsTyped,
    onSuccess: (_, tested) => {
      setProblem(null);
      setPassed(tested);
    },
    onError: (error) => fail(error),
    onSettled: () => {
      test.reset();
    },
  });
  const save = useMutation({
    mutationFn: () =>
      saveBackupTarget(fromDraft(draft), draft.kind === "s3" ? secret : undefined, view.version),
    onSuccess: async (saved) => {
      queryClient.setQueryData(backupsKey, saved);
      await queryClient.invalidateQueries({ queryKey: adminKeys.serverSettings });
      await onSaved(t("serverAdmin.backup.saved"));
    },
    onError: (error) => fail(error),
  });
  const remove = useMutation({
    mutationFn: () => saveBackupTarget(null, undefined, view.version),
    onSuccess: async (saved) => {
      queryClient.setQueryData(backupsKey, saved);
      await onSaved(t("serverAdmin.backup.removed"));
    },
    onError: (error) => fail(error, true),
  });
  // Someone else's target came in while the form was open: what was typed here stays, the rest
  // shows theirs, and a save goes out only after a new test. The form's own save closes it.
  if (seen.version !== view.version && !save.isPending && !remove.isPending) {
    const before = toDraft(seen.target);
    setSeen(view);
    setDraft(keepTyped(draft, before, stored));
    setPassed(null);
    // The question to remove was about the target before.
    setRemoving(false);
    if (
      problem?.conflict !== true &&
      (removing || JSON.stringify(draft) !== JSON.stringify(before))
    ) {
      setProblem({
        field: undefined,
        text: t(removing ? "serverAdmin.backup.removeConflict" : "serverAdmin.backup.conflict"),
        conflict: true,
      });
    }
  }
  const change = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setProblem(null);
  };
  const errorFor = (field: BackupField) => (problem?.field === field ? problem.text : undefined);
  const busy = test.isPending || save.isPending || remove.isPending;
  const tested = passed === signature;
  return (
    <>
      {leave.dialog}
      <FormCard
        ref={formRef}
        title={t("serverAdmin.backup.edit")}
        onSubmit={() => {
          if (tested && !busy) save.mutate();
        }}
        result={
          problem !== null ? (
            <FieldError announce={false}>
              {problem.conflict === true
                ? problem.text
                : `${t("serverAdmin.backup.testFailed")}${problem.field === undefined ? ` ${problem.text}` : ""}`}
            </FieldError>
          ) : tested ? (
            <Notice tone="success">{t("serverAdmin.backup.testPassed")}</Notice>
          ) : (
            <Hint>{t("serverAdmin.backup.testFirst")}</Hint>
          )
        }
        actions={
          <>
            {view.target === null ? null : (
              <Button variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
                {t("admin.common.remove")}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              {t("admin.common.cancel")}
            </Button>
            <Button disabled={busy} onClick={() => test.mutate(signature)}>
              {test.isPending ? t("common.loading") : t("datasources.drawer.test")}
            </Button>
            <Button variant="primary" type="submit" disabled={!tested || busy}>
              {t("admin.common.save")}
            </Button>
          </>
        }
      >
        <RadioGroup
          label={t("serverAdmin.backup.target")}
          value={draft.kind}
          onChange={(kind) => change({ kind })}
        >
          {(["local", "s3"] as const).map((kind) => (
            <Radio
              key={kind}
              value={kind}
              label={t(`serverAdmin.backup.${kind}`)}
              description={t(`serverAdmin.backup.${kind}Hint`)}
            />
          ))}
        </RadioGroup>
        {draft.kind === "local" ? (
          <Field
            label={t("dashboards.column.folder")}
            hint={t("serverAdmin.backup.pathHint")}
            error={errorFor("path")}
          >
            <Input
              mono
              spellCheck={false}
              autoComplete="off"
              value={draft.path}
              onChange={(event) => change({ path: event.currentTarget.value })}
            />
          </Field>
        ) : (
          <>
            {S3_FIELDS.map(({ field, title, placeholder }) => (
              <Field key={field} label={t(title)} error={errorFor(field)}>
                <Input
                  mono
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={placeholder}
                  value={draft[field]}
                  onChange={(event) => change({ [field]: event.currentTarget.value })}
                />
              </Field>
            ))}
            <Field
              label={t("serverAdmin.backup.secret")}
              hint={view.hasSecret ? t("serverAdmin.backup.secretStored") : undefined}
              error={errorFor("secretAccessKey")}
            >
              <Input
                type="password"
                autoComplete="new-password"
                placeholder={view.hasSecret ? "••••••••••••" : ""}
                value={draft.secret}
                onChange={(event) => change({ secret: event.currentTarget.value })}
              />
            </Field>
            <Checkbox
              label={t("serverAdmin.backup.pathStyle")}
              checked={draft.pathStyle}
              onChange={(event) => change({ pathStyle: event.currentTarget.checked })}
            />
          </>
        )}
      </FormCard>
      <ConfirmDialog
        alert
        open={removing}
        title={t("serverAdmin.backup.removeTitle")}
        confirmLabel={t("admin.common.remove")}
        busy={remove.isPending}
        onConfirm={() => {
          setRemoving(false);
          remove.mutate();
        }}
        onClose={() => setRemoving(false)}
      >
        {t("serverAdmin.backup.removeText")}
      </ConfirmDialog>
    </>
  );
}
