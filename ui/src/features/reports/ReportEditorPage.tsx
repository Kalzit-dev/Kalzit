import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { isApiError } from "../../api/client";
import { appRoute } from "../../app/baseRoutes";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Checkbox } from "../../components/Checkbox";
import { Field, FieldError, Input } from "../../components/Field";
import { FormAlert } from "../../components/FormAlert";
import { Hint } from "../../components/Hint";
import { Notice } from "../../components/Notice";
import { SaveBar } from "../../components/SaveBar";
import { Select } from "../../components/Select";
import { type Language, type MessageKey, useI18n } from "../../i18n/i18n";
import { formatLimitBytes } from "../../lib/bytes";
import { awaitsFirstAnswer } from "../../lib/firstAnswer";
import { keepTyped } from "../../lib/keepTyped";
import { isMissing, loadFailure } from "../../lib/loadFailure";
import { fill } from "../../lib/sentence";
import { browserZone, timeZones } from "../../lib/timeSettings";
import { showToast } from "../../lib/toasts";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { useStoredForm } from "../../lib/useStoredForm";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import { unsavedText, useLeaveGuard } from "../../shell/useLeaveGuard";
import { dashboardQuery, fetchDashboards } from "../dashboards/api";
import {
  ALL_VALUE,
  optionChoices,
  optionValues,
  readingOrder,
  type VariableModel,
} from "../dashboards/model";
import { rangeLabel } from "../dashboards/rangeLabel";
import { PRESETS } from "../dashboards/timeRange";
import { createReport, isReport, REPORTS_KEY, type Report, reportQuery, updateReport } from "./api";
import {
  changedParts,
  type DraftErrors,
  type DraftField,
  type DraftPart,
  draftFromReport,
  emptyDraft,
  type FormatChoice,
  inputOf,
  needsDashboard,
  nextRuns,
  type ReportDraft,
  reachable,
  SCHEDULE_KINDS,
  scheduleOf,
  upcomingFrom,
  validateDraft,
  WEEKDAYS,
  weekdayName,
} from "./model";
import { type RecipientEntry, RecipientsField } from "./RecipientsField";
import { ReportLoadFailed } from "./ReportLoadFailed";
import { errorField, errorRecipient, reportErrorText } from "./reasons";
import {
  EditorNotices,
  keepDraft,
  keptDraft,
  ReportPageFrame,
  staysOnReport,
  useDropDraftOnLeave,
} from "./reportPage";
import type { NewReportSearch } from "./routes";
import { REPORT_SENTENCE_STRONG, reportSentenceValues } from "./sentence";
import { ReportsFrame, Segmented, useReports, useReportTime } from "./shared";
import "../alerting/alerting.css";
import "./reports.css";
import "./reportEditor.css";

/** Values typed for variables wait for the dashboard, which knows which take several. */
const NEEDS_DASHBOARD = "reports.editor.needsDashboard" satisfies MessageKey;

/** In place of a dashboard's name until it is known, never shown: a name of some length. */
const NAME_ROOM = "n".repeat(24);

/** "Neuer Bericht": empty, from a dashboard as it is shown now, or a copy of another report. */
export function NewReportPage() {
  const search = useSearch({ from: "/_app/reports/new" }) as NewReportSearch;
  const { t, language, timeZone } = useI18n();
  const { orgId } = useReports();
  const copy = useQuery({
    ...reportQuery(orgId, search.copy ?? ""),
    enabled: search.copy !== undefined && orgId !== "",
  });
  // A copy that could not be read never opens as an empty form.
  const failure = search.copy === undefined ? null : loadFailure(copy);
  if (failure !== null) {
    return <ReportLoadFailed title={t("reports.copyFailed")} failure={failure} />;
  }
  if (search.copy !== undefined && copy.isPending) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  let initial = emptyDraft(timeZone ?? browserZone(), language);
  if (copy.data !== undefined) {
    initial = {
      ...draftFromReport(copy.data),
      name: t("reports.copyName", { name: copy.data.name }),
      // The copy of a suspended report starts paused: the original stays and runs again once its
      // creator's rights return, and both together would mail every recipient twice.
      paused: copy.data.suspended !== null,
    };
  } else if (search.dashboard !== undefined) {
    initial = {
      ...initial,
      dashboardId: search.dashboard,
      range:
        search.from !== undefined && search.to !== undefined ? `${search.from}|${search.to}` : "",
      variables: search.vars ?? {},
    };
  }
  return (
    <ReportEditor key={`${search.dashboard}:${search.copy}`} first={initial} copyOf={copy.data} />
  );
}

/** An existing report: its settings, and its runs on the page next to it. */
export function EditReportPage() {
  const { reportId } = useParams({ from: "/_app/reports/$reportId" });
  const { t } = useI18n();
  const { orgId } = useReports();
  const report = useQuery({ ...reportQuery(orgId, reportId), enabled: orgId !== "" });
  const failure = loadFailure(report);
  if (failure !== null) {
    return <ReportLoadFailed title={t("reports.loadFailed")} failure={failure} />;
  }
  if (report.data === undefined) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  return (
    <ReportEditor
      // Reading the report again keeps what is typed (useStoredForm decides).
      key={report.data.id}
      stored={report.data}
      first={fieldsOf(report.data)}
    />
  );
}

/**
 * A stored report's fields in the form. Whether it is paused is not one of them: that is changed
 * in the page's menu at once, and a save sends what was answered last.
 */
function fieldsOf(report: Report): ReportDraft {
  return { ...draftFromReport(report), paused: false };
}

/** Every dashboard the person can read, for the picker: an organization has a few hundred. */
async function allDashboards(orgId: string, signal: AbortSignal) {
  const all: { id: string; title: string }[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchDashboards(orgId, { cursor }, signal);
    all.push(...page.items.map((item) => ({ id: item.id, title: item.title })));
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return all.sort((a, b) => a.title.localeCompare(b.title));
}

const FORMATS: readonly FormatChoice[] = ["pdf", "csv", "both"];
/** The fields that can carry an error, from the top of the form down. */
const FIELD_ORDER: readonly DraftField[] = [
  "name",
  "dashboardId",
  "panelIds",
  "timeRange",
  "schedule",
  "day",
  "timeZone",
  "recipients",
  "formats",
];
const LANGUAGES: readonly Language[] = ["de", "en"];
/** How long Save waits for the members when a name entered as a recipient waits for them. */
const MEMBERS_WAIT_MS = 10_000;

/**
 * The report editor (board Reports.dc.html, frames 2 and 3): content, time range and variables,
 * schedule with its time zone, recipients, and format, under each other; the summary, the
 * preview and "send now" on the right. Nothing applies before Save; errors show at their field.
 */
function ReportEditor({
  first,
  stored,
  copyOf,
}: {
  /** What the form starts with. */
  first: ReportDraft;
  /** The report as last read; the editor takes a newer version over itself. */
  stored?: Report;
  /** The report a new one copies. */
  copyOf?: Report | undefined;
}) {
  const { dateLocale, t, language } = useI18n();
  const ids = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgId, orgName, permissions, status, canWrite, manages } = useReports();
  useDocumentTitle(stored === undefined ? "reports.new" : "reports.title");
  // The rebuilt editor (board Redesign089, frames 4, 5 and 8) behind the reports switch. Its
  // unsaved changes stay while the person looks at the report's preview or runs.
  const draftKey = stored?.id ?? "new";
  const [found, setFound] = useState<DraftErrors>({});
  const [kept] = useState(() => keptDraft(draftKey));
  const form = useStoredForm<Report, ReportDraft>({
    read: kept?.base ?? stored,
    first: kept?.base === undefined ? first : fieldsOf(kept.base),
    typed: kept?.draft,
    fieldsOf,
    changed: (from, to) => changedParts(from, to).length > 0,
    onTake: () => setFound({}),
  });
  const { initial, draft, setDraft } = form;
  // The newest version known: what the page's menu pauses, and whether it is paused.
  const latest = form.conflict ?? form.stored;
  const values = form.stored ?? copyOf;
  // What was entered as a recipient and is not on the list (yet). Save never goes past it: it
  // waits while the entry waits for the members, and stops at one that was refused.
  const [entry, setEntry] = useState<RecipientEntry>(null);
  const [saveWaits, setSaveWaits] = useState(false);
  const [membersLate, setMembersLate] = useState(false);
  const { me } = appRoute.useRouteContext();
  const changes = changedParts(initial, draft);
  // Someone else's report runs with its creator's rights: only the creator and organization
  // admins change, send or delete it; others who write reports may still pause it.
  const owns = stored === undefined || manages(stored);
  const readOnly = !canWrite || !owns;
  const leave = useLeaveGuard(
    !readOnly && changes.length > 0,
    unsavedText(t, changes.length),
    undefined,
    staysOnReport(draftKey),
  );
  const maxRecipients = status?.limits.maxRecipients ?? 20;
  const canCsv = permissions.has("data:export");

  const dashboards = useQuery({
    queryKey: [REPORTS_KEY, orgId, "dashboards"],
    queryFn: ({ signal }) => allDashboards(orgId, signal),
    enabled: orgId !== "",
    staleTime: 60_000,
  });
  const dashboard = useQuery({
    ...dashboardQuery(orgId, draft.dashboardId),
    enabled: orgId !== "" && draft.dashboardId !== "",
  });
  const listFailure = loadFailure(dashboards);
  const dashboardFailure = draft.dashboardId === "" ? null : loadFailure(dashboard);
  const model = dashboard.data?.model;
  const panels = model === undefined ? [] : readingOrder(model.panels);
  const variables = (model?.variables ?? []).filter((variable) => variable.type !== "constant");
  const multi = new Map(
    variables.filter((v) => v.multi === true).map((v) => [v.name, optionValues(v)]),
  );
  // That the dashboard is still missing is wrong only until it is there.
  const waited = found.dashboardId?.key === NEEDS_DASHBOARD && model !== undefined;
  const { dashboardId: _waited, ...others } = found;
  const shown: DraftErrors = waited ? others : found;
  const dashboardTitle =
    model?.title ??
    dashboards.data?.find((item) => item.id === draft.dashboardId)?.title ??
    stored?.dashboardTitle ??
    "";
  // The chosen dashboard's name is on its way: the sentences that name it hold their room.
  const naming =
    draft.dashboardId !== "" &&
    dashboardTitle === "" &&
    [dashboards, dashboard].some(awaitsFirstAnswer);
  // The sentence also names the dashboard's own range, which only the dashboard itself knows: with
  // the name alone (from the list) it would be a line shorter for a moment.
  const wording =
    naming || (draft.dashboardId !== "" && draft.range === "" && awaitsFirstAnswer(dashboard));
  // What the tabs keep: the changes while there are some, nothing once they are saved or undone.
  useEffect(() => {
    if (!readOnly) {
      keepDraft(draftKey, {
        draft,
        parts: changes.length,
        input: inputOf(draft, multi, undefined, values),
        base: form.stored,
      });
    }
  }, [readOnly, draftKey, draft, changes.length, multi, values, form.stored]);
  useDropDraftOnLeave(draftKey);
  const zoneTime = useReportTime(draft.timeZone);
  const schedule = scheduleOf(draft);
  const upcoming = nextRuns(schedule, draft.timeZone, upcomingFrom(stored, draft, Date.now()));

  // The list, the runs and the status only: reading this report anew must not put the stored one over
  // the draft.
  const refreshOthers = () =>
    Promise.all(
      ["list", "runs", "status"].map((part) =>
        queryClient.invalidateQueries({ queryKey: [REPORTS_KEY, orgId, part] }),
      ),
    );
  const save = useMutation({
    mutationFn: ({ sent }: { sent: ReportDraft }) => {
      if (form.stored === undefined) {
        return createReport(orgId, inputOf(sent, multi, undefined, values));
      }
      const { id, version, paused } = form.stored;
      return updateReport(orgId, id, inputOf({ ...sent, paused }, multi, version, values));
    },
    onSuccess: async (saved, { sent }) => {
      // What was typed since it was sent goes on as an unsaved change of the saved version: on
      // whichever of the report's pages the person is by now, and on the page of a new report.
      const typed = stored === undefined ? draft : keptDraft(draftKey)?.draft;
      if (typed !== undefined) {
        const base = fieldsOf(saved);
        const next = keepTyped(typed, sent, base);
        keepDraft(saved.id, {
          draft: next,
          parts: changedParts(base, next).length,
          input: inputOf(next, multi, undefined, saved),
          base: saved,
        });
      }
      if (stored !== undefined) form.onSaved(saved, sent);
      showToast({ message: t("reports.saved", { name: saved.name }) });
      queryClient.setQueryData([REPORTS_KEY, orgId, "one", saved.id], saved);
      if (stored === undefined) {
        keepDraft(draftKey, null);
        leave.release();
        void navigate({ to: "/reports/$reportId", params: { reportId: saved.id } });
      }
      await refreshOthers();
    },
    onError: (error) => {
      if (isApiError(error, "version_conflict") && isReport(error.current)) {
        form.setConflict(error.current);
      }
    },
  });
  // Not while a save runs: the version read then may be its own.
  if (!save.isPending) form.follow(stored);

  /** "Gespeicherten Stand laden": the newest one, or the one the conflict came with. */
  async function loadSaved() {
    if (stored === undefined) return;
    const newest = await queryClient
      .fetchQuery({ ...reportQuery(orgId, stored.id), staleTime: 0 })
      .catch((error: unknown) => {
        if (form.conflict === null) showToast({ message: reportErrorText(t, error), error: true });
        return form.conflict;
      });
    if (newest === null) return;
    form.startOver(newest);
    save.reset();
  }

  function update(patch: Partial<ReportDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function submit() {
    setMembersLate(false);
    const { recipients, ...rest } = validateDraft(draft, maxRecipients);
    // With an entry in the field, the field says what is wrong with it, not that none is there.
    const errors: DraftErrors =
      recipients === undefined || (entry !== null && draft.recipients.length === 0)
        ? rest
        : { ...rest, recipients };
    if (model === undefined && errors.dashboardId === undefined && needsDashboard(draft, values)) {
      errors.dashboardId = { key: NEEDS_DASHBOARD };
    }
    setFound(errors);
    // In the order of the form, so focus goes to the first field with a problem.
    const first = FIELD_ORDER.find((field) => errors[field] !== undefined);
    if (first !== undefined) {
      document.getElementById(`${ids}-${first}`)?.focus();
      return;
    }
    if (entry === "waits") {
      setSaveWaits(true);
      return;
    }
    if (entry === "refused") {
      document.getElementById(`${ids}-recipients`)?.focus();
      return;
    }
    save.mutate({ sent: draft });
  }

  // The entry Save waited for is on the list now, or refused.
  const entrySettled = useEffectEvent(() => {
    setSaveWaits(false);
    submit();
  });
  useEffect(() => {
    if (saveWaits && entry !== "waits") {
      entrySettled();
    }
  }, [saveWaits, entry]);
  // The members do not come: Save gives up and says so; the entry goes on waiting.
  useEffect(() => {
    if (!saveWaits) {
      return;
    }
    const timer = window.setTimeout(() => {
      setSaveWaits(false);
      setMembersLate(true);
      document.getElementById(`${ids}-recipients`)?.focus();
    }, MEMBERS_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [saveWaits, ids]);

  const refused = save.isError && isApiError(save.error, "version_conflict");
  const conflict = form.conflict !== null || refused;
  // A server reason that belongs to a field shows there; the others above the form.
  const serverField = save.isError && !refused ? errorField(save.error) : undefined;
  const fieldError = (field: DraftField): string | undefined => {
    const own = shown[field];
    if (own !== undefined) return t(own.key, own.params ?? {});
    if (serverField === field) return reportErrorText(t, save.error);
    return undefined;
  };
  const formError =
    save.isError && !refused && serverField === undefined ? reportErrorText(t, save.error) : null;

  const title = stored === undefined ? t("reports.new") : stored.name;
  const rangeOptions = [
    ...PRESETS.filter((preset) => preset.fiscal !== true).map((preset) => ({
      value: `${preset.from}|${preset.to}`,
      label: t(preset.label),
    })),
  ];
  if (draft.range !== "" && !rangeOptions.some((option) => option.value === draft.range)) {
    const [from = "", to = ""] = draft.range.split("|");
    rangeOptions.unshift({
      value: draft.range,
      label: rangeLabel(t, dateLocale, { from, to }, draft.timeZone),
    });
  }
  // Before a dashboard is chosen its range is not known: the words alone then.
  const ownRange =
    model === undefined
      ? t("reports.variables.saved")
      : t("reports.range.dashboard", {
          range: rangeLabel(t, dateLocale, model.timeRange, null),
        });
  const rangeText =
    draft.range === ""
      ? ownRange
      : (rangeOptions.find((option) => option.value === draft.range)?.label ?? "");
  // Members who left the organization: in no run, and gone from the report with the next save.
  const gone = (stored?.recipients ?? []).filter((recipient) => !reachable(recipient)).length;
  const zones = timeZones();
  const csvChosen = draft.format !== "pdf";
  const previewBlocked = draft.dashboardId === "" || status?.enabled === false;

  const nameFields = (
    <>
      <Field id={`${ids}-name`} label={t("reports.name")} error={fieldError("name")} announceError>
        <Input
          value={draft.name}
          maxLength={200}
          onChange={(event) => update({ name: event.target.value })}
        />
      </Field>
      <Field id={`${ids}-description`} label={t("reports.description")}>
        <Input
          value={draft.description}
          maxLength={1000}
          onChange={(event) => update({ description: event.target.value })}
        />
      </Field>
    </>
  );
  const contentFields = (
    <>
      <Field
        id={`${ids}-dashboardId`}
        label={t("reports.dashboard")}
        error={fieldError("dashboardId")}
        announceError
      >
        <Select
          value={draft.dashboardId}
          onChange={(id) =>
            update({ dashboardId: id, panelIds: [], allPanels: true, variables: {} })
          }
        >
          <option value="" hidden>
            {t("reports.dashboardPick")}
          </option>
          {(dashboards.data ?? []).map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
          {draft.dashboardId !== "" &&
          dashboards.data?.some((item) => item.id === draft.dashboardId) !== true ? (
            <option value={draft.dashboardId}>{dashboardTitle}</option>
          ) : null}
        </Select>
      </Field>
      {listFailure === null ? null : (
        <LoadFailedNotice text={t("reports.dashboardsFailed")} failure={listFailure} />
      )}
      {dashboardFailure === null ? null : isMissing(dashboardFailure.error) ? (
        <FieldError>{t("reports.reason.dashboard_unknown")}</FieldError>
      ) : (
        <LoadFailedNotice text={t("reports.panelsFailed")} failure={dashboardFailure} />
      )}
      {draft.dashboardId === "" ? null : (
        <>
          <Segmented
            label={t("reports.scope")}
            value={draft.allPanels ? "all" : "some"}
            options={[
              { value: "all", label: t("reports.scope.all") },
              { value: "some", label: t("reports.scope.some") },
            ]}
            onChange={(value) => update({ allPanels: value === "all" })}
          />
          {draft.allPanels ? null : (
            <fieldset
              className="alert-fieldset"
              id={`${ids}-panelIds`}
              tabIndex={-1}
              aria-describedby={
                fieldError("panelIds") === undefined ? undefined : `${ids}-panelIds-error`
              }
            >
              <legend className="visually-hidden">{t("reports.scope.some")}</legend>
              {dashboard.isPending && dashboardFailure === null ? (
                <p className="loading">{t("common.loading")}</p>
              ) : null}
              <ul className="alert-pick-list">
                {panels.map((panel) => (
                  <li key={panel.id}>
                    <Checkbox
                      className="alert-pick"
                      label={
                        <span className="alert-pick__name">
                          {panel.title === "" ? t("reports.panels.untitled") : panel.title}
                        </span>
                      }
                      checked={draft.panelIds.includes(panel.id)}
                      onChange={(event) => {
                        const chosen = event.currentTarget.checked
                          ? [...draft.panelIds, panel.id]
                          : draft.panelIds.filter((id) => id !== panel.id);
                        // In the dashboard's order, as the report shows them.
                        update({
                          panelIds: panels
                            .map((item) => item.id)
                            .filter((id) => chosen.includes(id)),
                        });
                      }}
                    />
                  </li>
                ))}
              </ul>
              {fieldError("panelIds") === undefined ? null : (
                <FieldError id={`${ids}-panelIds-error`}>{fieldError("panelIds")}</FieldError>
              )}
            </fieldset>
          )}
        </>
      )}
    </>
  );
  const rangeFields = (
    <>
      <Field
        id={`${ids}-timeRange`}
        label={t("reports.range")}
        hint={t("reports.range.hint")}
        error={fieldError("timeRange")}
        announceError
      >
        <Select value={draft.range} onChange={(range) => update({ range })}>
          <option value="">{ownRange}</option>
          {rangeOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </Field>
      {variables.length === 0 ? null : (
        <div className="alert-grid2">
          {variables.map((variable) => (
            <VariableField
              key={variable.name}
              id={`${ids}-var-${variable.name}`}
              variable={variable}
              value={draft.variables[variable.name] ?? ""}
              onChange={(value) =>
                update({ variables: { ...draft.variables, [variable.name]: value } })
              }
            />
          ))}
        </div>
      )}
    </>
  );
  const scheduleFields = (
    <>
      <Segmented
        label={t("reports.col.schedule")}
        value={draft.kind}
        options={SCHEDULE_KINDS.map((kind) => ({
          value: kind,
          label: t(`reports.schedule.${kind}`),
        }))}
        onChange={(kind) => update({ kind })}
      />
      {draft.kind === "weekly" ? (
        // biome-ignore lint/a11y/useSemanticElements: a row of toggle buttons, not a form's field set
        <div className="report-days" role="group" aria-label={t("reports.schedule.days")}>
          {WEEKDAYS.map((day) => (
            <Button
              key={day}
              variant="ghost"
              size="small"
              pressed={draft.weekdays.includes(day)}
              title={weekdayName(dateLocale, day, "long")}
              onClick={() =>
                update({
                  weekdays: draft.weekdays.includes(day)
                    ? draft.weekdays.filter((item) => item !== day)
                    : [...draft.weekdays, day],
                })
              }
            >
              {weekdayName(dateLocale, day, "short")}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="alert-grid3">
        {draft.kind === "cron" ? (
          <Field
            id={`${ids}-schedule`}
            label={t("reports.schedule.cron")}
            hint={t("reports.schedule.cronHint")}
            error={fieldError("schedule")}
            announceError
          >
            <Input
              mono
              value={draft.cron}
              spellCheck={false}
              onChange={(event) => update({ cron: event.target.value })}
            />
          </Field>
        ) : (
          <Field
            id={`${ids}-schedule`}
            label={t("reports.schedule.time")}
            error={fieldError("schedule")}
            announceError
          >
            <Input
              type="time"
              value={draft.time}
              onChange={(event) => update({ time: event.target.value })}
            />
          </Field>
        )}
        {draft.kind === "monthly" ? (
          <Field
            id={`${ids}-day`}
            label={t("reports.schedule.day")}
            error={fieldError("day")}
            announceError
          >
            <Input
              inputMode="numeric"
              value={draft.day}
              onChange={(event) => update({ day: event.target.value })}
            />
          </Field>
        ) : null}
        <Field
          id={`${ids}-timeZone`}
          label={t("reports.schedule.zone")}
          error={fieldError("timeZone")}
          announceError
        >
          <Select value={draft.timeZone} onChange={(timeZone) => update({ timeZone })}>
            {zones.includes(draft.timeZone) ? null : (
              <option value={draft.timeZone}>{draft.timeZone}</option>
            )}
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {upcoming.length === 0 ? null : (
        <p className="alert-muted report-next">
          {t("reports.schedule.next", {
            times: upcoming.map((at) => zoneTime.dayTime(at)).join(" · "),
          })}
        </p>
      )}
    </>
  );
  const recipientFields = (
    <>
      <RecipientsField
        id={`${ids}-recipients`}
        orgId={orgId}
        recipients={draft.recipients}
        onChange={(recipients) => {
          update({ recipients });
          // The server's refusal names a recipient by position; with the list changed it
          // no longer says which one, and the next save asks again.
          if (serverField === "recipients") save.reset();
        }}
        onEntry={setEntry}
        onTyping={() => {
          setEntry(null);
          setSaveWaits(false);
          setMembersLate(false);
        }}
        error={
          membersLate && entry === "waits"
            ? t("reports.recipients.membersLate")
            : fieldError("recipients")
        }
        errorIndex={serverField === "recipients" ? errorRecipient(save.error) : undefined}
        status={status}
        saving={save.isPending}
        disabled={readOnly}
      />
      {gone === 0 ? null : (
        <p className="alert-hint">{t("reports.recipients.gone", { count: gone })}</p>
      )}
      <p className="alert-hint">
        {dashboardTitle !== "" ? (
          `${t("reports.recipients.hint", { dashboard: dashboardTitle })} `
        ) : naming ? (
          <span className="report-editor__room" aria-hidden="true">
            {t("reports.recipients.hint", { dashboard: NAME_ROOM })}{" "}
          </span>
        ) : null}
        {status?.allowExternalRecipients === true
          ? status.externalDomains.length === 0
            ? t("reports.recipients.external")
            : t("reports.recipients.externalDomains", {
                domains: status.externalDomains.join(", "),
              })
          : t("reports.recipients.externalOff", { org: orgName })}
      </p>
    </>
  );
  const formatFields = (
    <>
      <Segmented
        label={t("reports.col.format")}
        value={draft.format}
        options={FORMATS.map((format) => ({
          value: format,
          label: format === "both" ? t("reports.format.both") : format.toUpperCase(),
          disabled: format !== "pdf" && !canCsv,
        }))}
        onChange={(format) => update({ format })}
      />
      {fieldError("formats") === undefined ? null : (
        <FieldError id={`${ids}-formats`}>{fieldError("formats")}</FieldError>
      )}
      {canCsv ? null : <p className="alert-hint">{t("reports.reason.csv_needs_export")}</p>}
      <p className="alert-hint">
        {t(csvChosen ? "reports.format.csvNote" : "reports.format.pdfNote")}
      </p>
      {csvChosen ? (
        <Checkbox
          label={t("reports.format.csvOneFile")}
          description={t("reports.format.csvOneFileNote")}
          checked={draft.csvOneFile}
          onChange={(event) => update({ csvOneFile: event.target.checked })}
        />
      ) : null}
      <div className="alert-grid2">
        <Field
          id={`${ids}-language`}
          label={t("reports.language")}
          hint={t("reports.language.hint")}
        >
          <Select
            value={draft.language}
            onChange={(value) => update({ language: value === "de" ? "de" : "en" })}
          >
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {t(`language.${code}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </>
  );

  const missing = FIELD_ORDER.filter((field) => shown[field] !== undefined);
  const sentence = reportSentenceValues(t, language, dateLocale, {
    schedule,
    timeZone: draft.timeZone,
    dashboard: wording ? NAME_ROOM : dashboardTitle,
    panels: draft.allPanels ? null : draft.panelIds.length,
    format: draft.format,
    recipients: draft.recipients.length,
    range: rangeText,
  });
  const body = (
    <>
      {conflict ? (
        <Notice
          tone="warning"
          role="alert"
          actions={
            <Button size="small" onClick={() => void loadSaved()}>
              {t("reports.conflictLoad")}
            </Button>
          }
        >
          {t("reports.editor.conflict")}
        </Notice>
      ) : null}
      <FormAlert className="live-region">{formError}</FormAlert>
      <div className="report-editor">
        <fieldset className="report-form report-editor__form" disabled={readOnly}>
          <legend className="visually-hidden">{t("reports.tab.settings")}</legend>
          {missing.length === 0 ? null : (
            <Notice tone="danger" className="report-editor__missing">
              <p className="report-editor__missing-title">
                {missing.length === 1
                  ? t("reports.editor.missingOne")
                  : t("reports.editor.missingMany", { count: missing.length })}
              </p>
              <ul className="report-editor__missing-list">
                {missing.map((field) => (
                  <li key={field}>
                    <Button
                      variant="link"
                      onClick={() => document.getElementById(`${ids}-${field}`)?.focus()}
                    >
                      {t(FIELD_LABELS[field])}
                    </Button>
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          <Card title={t("reports.editor.general")} titleAs="h2" padded>
            <div className="report-editor__fields">{nameFields}</div>
          </Card>
          <Card title={t("reports.step.content")} titleAs="h2" padded>
            <div className="report-editor__fields">{contentFields}</div>
          </Card>
          <Card title={t("reports.step.range")} titleAs="h2" padded>
            <div className="report-editor__fields">{rangeFields}</div>
          </Card>
          <Card title={t("reports.col.schedule")} titleAs="h2" padded>
            <div className="report-editor__fields">{scheduleFields}</div>
          </Card>
          <Card
            title={t("reports.col.recipients")}
            titleAs="h2"
            padded
            headerEnd={
              <span className="report-editor__count">
                {t("reports.recipients.count", {
                  count: draft.recipients.length,
                  max: maxRecipients,
                })}
              </span>
            }
          >
            <div className="report-editor__fields">{recipientFields}</div>
          </Card>
          <Card title={t("reports.editor.formatMail")} titleAs="h2" padded>
            <div className="report-editor__fields">{formatFields}</div>
          </Card>
        </fieldset>
        <aside className="report-editor__side" aria-label={t("reports.editor.arrives")}>
          <Card title={t("reports.editor.arrives")} titleAs="h2" padded>
            <div className="report-editor__summary">
              <p
                className={
                  wording
                    ? "report-editor__sentence report-editor__room"
                    : "report-editor__sentence"
                }
                aria-hidden={wording || undefined}
              >
                {fill(t("reports.sentence.text"), sentence, REPORT_SENTENCE_STRONG)}
              </p>
              {upcoming.length === 0 ? null : (
                <>
                  <h3 className="report-editor__subtitle">{t("reports.editor.nextRuns")}</h3>
                  <ul className="report-editor__runs">
                    {upcoming.map((at) => (
                      <li key={at}>{zoneTime.dayTime(at)}</li>
                    ))}
                  </ul>
                </>
              )}
              <p className="report-editor__note">
                {status === undefined
                  ? null
                  : `${t("reports.editor.limit", {
                      size: formatLimitBytes(status.limits.maxAttachmentBytes, language),
                    })} `}
                {stored === undefined || stored.ownerId === me.id
                  ? t("reports.rights.yours")
                  : t("reports.rights.owner", {
                      name: stored.ownerName ?? t("reports.ownerGone"),
                    })}
              </p>
              {readOnly ? null : (
                <Button
                  icon="eye"
                  aria-disabled={previewBlocked || undefined}
                  aria-describedby={previewBlocked ? `${ids}-preview-why` : undefined}
                  onClick={() => {
                    if (previewBlocked) return;
                    // The preview tab draws the form as it stands, saved or not (frame 6).
                    keepDraft(draftKey, {
                      draft,
                      parts: Math.max(changes.length, stored === undefined ? 1 : 0),
                      input: inputOf(draft, multi, undefined, values),
                      base: form.stored,
                    });
                    void (stored === undefined
                      ? navigate({ to: "/reports/new/preview" })
                      : navigate({
                          to: "/reports/$reportId/preview",
                          params: { reportId: stored.id },
                        }));
                  }}
                >
                  {t("reports.preview")}
                </Button>
              )}
              {!readOnly && draft.dashboardId === "" ? (
                <Hint id={`${ids}-preview-why`}>{t("reports.dashboardPick")}</Hint>
              ) : null}
              {stored === undefined && !readOnly ? <Hint>{t("reports.tip")}</Hint> : null}
            </div>
          </Card>
        </aside>
      </div>
      {readOnly ? null : (
        <SaveBar
          placement="form"
          changes={changes.map((part) => t(PART_LABELS[part]))}
          always={stored === undefined}
          saveLabel={stored === undefined ? t("reports.editor.create") : undefined}
          saving={save.isPending || saveWaits}
          onSave={() => !save.isPending && !saveWaits && submit()}
          onDiscard={
            latest === undefined
              ? undefined
              : () => {
                  form.startOver(latest);
                  save.reset();
                }
          }
        />
      )}
      {leave.dialog}
    </>
  );
  if (stored === undefined) {
    return (
      <ReportsFrame
        title={title}
        crumbs={[{ label: t("reports.title"), link: { to: "/reports" } }, { label: title }]}
      >
        <EditorNotices
          stored={undefined}
          // A suspended report stays, so its copy starts paused.
          copiedFrom={copyOf?.suspended === null ? undefined : copyOf}
          paused={false}
          canWrite={canWrite}
          owns
          meId={me.id}
          full={status !== undefined && status.reports >= status.limits.maxReportsPerOrg}
          max={status?.limits.maxReportsPerOrg ?? 0}
          onResume={() => undefined}
        />
        {body}
      </ReportsFrame>
    );
  }
  return (
    <ReportPageFrame
      stored={stored}
      paused={latest?.paused}
      version={latest?.version}
      draftDashboardId={draft.dashboardId}
      // A new version with the same fields: the next save counts from it.
      onPaused={form.meet}
      onOnlyPdf={() => update({ format: "pdf" })}
      onLeave={() => {
        keepDraft(draftKey, null);
        leave.release();
      }}
    >
      {body}
    </ReportPageFrame>
  );
}

/** A variable's fixed value: its choices where it has some, free text otherwise. */
function VariableField({
  id,
  variable,
  value,
  onChange,
}: {
  id: string;
  variable: VariableModel;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const label =
    variable.label === undefined || variable.label === "" ? variable.name : variable.label;
  const choices =
    variable.multi === true || (variable.type !== "custom" && variable.type !== "interval")
      ? []
      : optionChoices(variable);
  // "All" is kept as the marker, so each run reads the values anew; typing the word picks it.
  const offersAll = variable.includeAll === true;
  const allText = t("reports.variables.all");
  if (choices.length > 0) {
    return (
      <Field id={id} label={label}>
        <Select value={value} onChange={onChange}>
          <option value="">{t("reports.variables.saved")}</option>
          {offersAll ? <option value={ALL_VALUE}>{allText}</option> : null}
          {choices.some((choice) => choice.value === value) ||
          value === "" ||
          value === ALL_VALUE ? null : (
            <option value={value}>{value}</option>
          )}
          {choices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </Select>
      </Field>
    );
  }
  return (
    <Field
      id={id}
      label={label}
      {...(variable.multi === true ? { hint: t("reports.variables.multi") } : {})}
    >
      <Input
        value={
          offersAll && value.split(",").some((part) => part.trim() === ALL_VALUE) ? allText : value
        }
        placeholder={t("reports.variables.saved")}
        onChange={(event) =>
          onChange(offersAll && event.target.value === allText ? ALL_VALUE : event.target.value)
        }
      />
    </Field>
  );
}

/** The names of the fields an error summary links to (board Redesign089, frame 5). */
const FIELD_LABELS: Readonly<Record<DraftField, MessageKey>> = {
  name: "reports.name",
  dashboardId: "reports.dashboard",
  panelIds: "reports.scope.some",
  timeRange: "reports.range",
  schedule: "reports.col.schedule",
  day: "reports.schedule.day",
  timeZone: "reports.schedule.zone",
  recipients: "reports.col.recipients",
  formats: "reports.col.format",
};

/** The names of the parts a change is counted in, for the save bar. */
const PART_LABELS: Readonly<Record<DraftPart, MessageKey>> = {
  name: "reports.name",
  description: "reports.description",
  content: "reports.step.content",
  range: "reports.range",
  variables: "reports.editor.variables",
  schedule: "reports.col.schedule",
  recipients: "reports.col.recipients",
  format: "reports.col.format",
  language: "reports.language",
};
