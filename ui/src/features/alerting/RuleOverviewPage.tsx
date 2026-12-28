import { type UseQueryResult, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { Button, buttonClass } from "../../components/Button";
import { Card } from "../../components/Card";
import { ConfirmDialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { List, Row } from "../../components/List";
import { Notice } from "../../components/Notice";
import { Page, PageActions } from "../../components/Page";
import { ActionBar } from "../../components/SaveBar";
import { Skeleton } from "../../components/Skeleton";
import { StateStrip } from "../../components/StateStrip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "../../components/Table";
import { TabLinks } from "../../components/Tabs";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { type Translate, useI18n } from "../../i18n/i18n";
import { awaitsFirstAnswer } from "../../lib/firstAnswer";
import { isMissing, type LoadFailure, loadFailure } from "../../lib/loadFailure";
import { dateTimeFormat } from "../../lib/regionalFormat";
import { fill, fillText } from "../../lib/sentence";
import { zoneOption } from "../../lib/timeSettings";
import { showToast } from "../../lib/toasts";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { Held } from "../../shell/Held";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import { usePhone } from "../../styles/breakpoints";
import { dashboardQuery } from "../dashboards/api";
import { datasourcesQuery } from "../datasources/api";
import { isLocked, ManagedBadge, useManaged } from "../provisioning/Managed";
import {
  ALERTING_KEY,
  type ContactPoint,
  contactPointsQuery,
  deleteRule,
  fetchHistory,
  type HistoryEntry,
  type Instance,
  type Rule,
  ruleQuery,
  setRulePaused,
} from "./api";
import { detailText, HistoryView, STATE_TONES } from "./HistoryPage";
import { alertingErrorText, evalErrorText } from "./reasons";
import type { RuleHistorySearch } from "./routes";
import { durationText, formatNumber, labelPairs, type Segment, STATE_ORDER } from "./ruleModel";
import { instanceSegments, OVERVIEW_HOURS, recentActivity } from "./ruleOverview";
import {
  CHECK_SENTENCE_STRONG,
  checkSentenceParts,
  RULE_SENTENCE_STRONG,
  ruleSentenceParts,
} from "./sentence";
import {
  AlertingForbidden,
  AlertingLoadFailed,
  LabelChips,
  StateLabel,
  stateKey,
  useAlerting,
  useAlertTime,
} from "./shared";
import "./alerting.css";
import "./ruleOverview.css";

/**
 * One rule's own pages with the alerting switch on (board Redesign089, frame 11, D9): the
 * overview with the rule as a sentence, its instances with their last 24 hours, what happened
 * last, where it goes and its facts; and its history as a tab. A click on a rule, "Regel öffnen"
 * in a notification and the badge at a panel land here; "Bearbeiten" opens the editor under
 * `…/edit`. Everything comes from answers the server gives anyway (the rule with its instances
 * and ways, the history with `rule=`); people who may not read the rule's source see states and
 * counts, "Labels verborgen" and "Wert verborgen", as everywhere.
 */

const ruleKeys = {
  activity: (orgId: string, ruleId: string) => [ALERTING_KEY, orgId, "rule-activity", ruleId],
};

/** As fresh as the list: states change with every evaluation. */
const REFRESH_MS = 30_000;

/** The rule, kept fresh while the page is open; the frame and both tabs read it. */
function useRule(orgId: string, ruleId: string) {
  return useQuery({
    ...ruleQuery(orgId, ruleId),
    enabled: orgId !== "",
    staleTime: 10_000,
    // A rule that is gone or closed to the person is not asked for again on its own.
    refetchInterval: (query) => (isMissing(query.state.error) ? false : REFRESH_MS),
  });
}

/** The page while the rule loads, cannot be read, or is gone. */
function RuleFallback({
  state,
  failure,
}: {
  state: "loading" | "forbidden" | "error";
  failure?: LoadFailure;
}) {
  const { t } = useI18n();
  useDocumentTitle("alerting.editor.title");
  return (
    <Page title={t("alerting.editor.title")}>
      <Breadcrumbs
        crumbs={[
          { label: t("alerting.title"), link: { to: "/alerting" } },
          { label: t("alerting.tab.rules"), link: { to: "/alerting" } },
        ]}
      />
      {state === "loading" ? (
        <div className="rule-overview__loading" aria-busy="true">
          <Skeleton lines={6} />
        </div>
      ) : state === "forbidden" ? (
        <AlertingForbidden />
      ) : failure !== undefined && !isMissing(failure.error) ? (
        <AlertingLoadFailed
          title={t("alerting.editor.loadFailed")}
          error={failure.error}
          onRetry={failure.retry}
        />
      ) : (
        <EmptyState
          icon="alert"
          title={t("alerting.editor.notFound")}
          action={{
            label: t("alerting.overview.toRules"),
            look: "secondary",
            link: (look) => <Link to="/alerting" search={{}} {...look} />,
          }}
        >
          {alertingErrorText(t, failure?.error)}
        </EmptyState>
      )}
    </Page>
  );
}

/** The rule's frame on both tabs, or the fallback while it is not there. */
function RulePageShell({ children }: { children: (rule: Rule) => ReactNode }) {
  const { ruleId = "" } = useParams({ strict: false });
  const { orgId, permissions } = useAlerting();
  const rule = useRule(orgId, ruleId);
  if (permissions.loaded && !permissions.has("alerts:read")) {
    return <RuleFallback state="forbidden" />;
  }
  // A refresh that fails leaves the page as it is, unless it says that the rule is gone or closed
  // to the person by now: then its last states would stay on screen for good.
  const failure = isMissing(rule.error)
    ? { error: rule.error, retry: () => void rule.refetch() }
    : loadFailure(rule);
  if (failure !== null) return <RuleFallback state="error" failure={failure} />;
  if (rule.data === undefined) return <RuleFallback state="loading" />;
  return <RuleFrame rule={rule.data}>{children(rule.data)}</RuleFrame>;
}

export function RuleOverviewPage() {
  return <RulePageShell>{(rule) => <Overview rule={rule} />}</RulePageShell>;
}

/** The tab "Verlauf": the history of the organization, on this rule only (route table 19). */
export function RuleHistoryPage() {
  const search = useSearch({ strict: false }) as RuleHistorySearch;
  const navigate = useNavigate();
  return (
    <RulePageShell>
      {(rule) => (
        <HistoryView
          ruleId={rule.id}
          search={search}
          onSearch={(patch) => {
            const { rule: _rule, ...next } = { ...search, ...patch };
            void navigate({
              to: "/alerting/rules/$ruleId/history",
              params: { ruleId: rule.id },
              search: next,
            });
          }}
        />
      )}
    </RulePageShell>
  );
}

/**
 * Header, tabs and notices of a rule: the name with its state and labels, "Stummschalten" and
 * "Bearbeiten", and under "Mehr" pause, duplicate, the panel and delete.
 */
function RuleFrame({ rule, children }: { rule: Rule; children: ReactNode }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgId, status, canWrite } = useAlerting();
  const phone = usePhone();
  useDocumentTitle("alerting.editor.title");
  const managed = useManaged("alertRule", rule.id);
  const locked = isLocked(managed);
  const [deleting, setDeleting] = useState(false);
  // Someone who may neither read nor query the source cannot change, pause or delete the rule
  // (alerts.datasource_forbidden); they may open its settings to read them.
  const changeable = canWrite && !rule.queryHidden;
  const refresh = () => queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
  const pause = useMutation({
    mutationFn: (paused: boolean) => setRulePaused(orgId, rule.id, paused),
    onSuccess: async (saved) => {
      queryClient.setQueryData([ALERTING_KEY, orgId, "rule", saved.id], saved);
      showToast({
        message: t(saved.paused ? "alerting.rules.paused" : "alerting.rules.resumed", {
          name: saved.name,
        }),
      });
      await refresh();
    },
    onError: (error) => showToast({ message: alertingErrorText(t, error), error: true }),
  });
  const remove = useMutation({
    mutationFn: () => deleteRule(orgId, rule.id),
    onSuccess: async () => {
      setDeleting(false);
      showToast({ message: t("alerting.rules.deleted", { name: rule.name }) });
      queryClient.removeQueries({ queryKey: [ALERTING_KEY, orgId, "rule", rule.id] });
      await refresh();
      void navigate({ to: "/alerting", search: {} });
    },
  });

  const more: ToolbarMenuEntry[] = [];
  if (changeable) {
    more.push(
      {
        key: "pause",
        label: t(rule.paused ? "alerting.rules.menu.resume" : "alerting.rules.menu.pause"),
        onSelect: () => !pause.isPending && pause.mutate(!rule.paused),
      },
      {
        key: "duplicate",
        label: t("alerting.rules.menu.duplicate"),
        icon: "copy",
        onSelect: () => void navigate({ to: "/alerting/rules/new", search: { from: rule.id } }),
      },
    );
  }
  if (rule.dashboardId !== null) {
    const dashboardId = rule.dashboardId;
    more.push({
      key: "panel",
      label: t("alerting.rules.menu.panel"),
      icon: "dashboards",
      onSelect: () =>
        void navigate({
          to: "/dashboards/$dashboardId",
          params: { dashboardId },
          search: rule.panelId === null ? {} : { viewPanel: rule.panelId },
        }),
    });
  }
  if (changeable && !locked) {
    more.push(
      { kind: "separator", key: "sep" },
      {
        key: "delete",
        label: t("alerting.rules.menu.delete"),
        icon: "trash",
        danger: true,
        onSelect: () => setDeleting(true),
      },
    );
  }
  const instances = Object.values(rule.instanceCounts).reduce((a, b) => a + (b ?? 0), 0);
  const mainActions = canWrite ? (
    <>
      <Link
        to="/alerting/silences"
        search={{ rule: rule.id }}
        className={buttonClass({ variant: "secondary" })}
      >
        <Icon name="bellOff" />
        {t("alerting.rules.silence")}
      </Link>
      <Link
        to="/alerting/rules/$ruleId/edit"
        params={{ ruleId: rule.id }}
        className={buttonClass({ variant: changeable && !locked ? "primary" : "secondary" })}
      >
        <Icon name={changeable && !locked ? "edit" : "eye"} />
        {t(changeable && !locked ? "alerting.overview.edit" : "alerting.overview.settings")}
      </Link>
    </>
  ) : null;

  return (
    <Page title={rule.name} {...(rule.description === "" ? {} : { lead: rule.description })}>
      <Breadcrumbs
        crumbs={[
          { label: t("alerting.title"), link: { to: "/alerting" } },
          { label: t("alerting.tab.rules"), link: { to: "/alerting" } },
          { label: rule.name },
        ]}
      />
      <PageActions>
        {phone ? null : mainActions}
        {more.length === 0 ? null : (
          <ToolbarMenu
            label={t("alerting.rules.menu.label", { name: rule.name })}
            icon="more"
            text={t("alerting.overview.more")}
            appearance="button"
            entries={more}
          />
        )}
      </PageActions>
      <div className="rule-overview">
        <p className="rule-overview__state">
          {rule.paused ? (
            <StateLabel state="paused" />
          ) : rule.state === null ? (
            <span className="rule-overview__muted">{t("alerting.rules.notEvaluated")}</span>
          ) : (
            <StateLabel state={rule.state} />
          )}
          <LabelChips labels={rule.labels} />
          <ManagedBadge record={managed} name={rule.name} compact />
        </p>
        <TabLinks
          label={t("alerting.overview.tabs")}
          items={[
            {
              key: "overview",
              label: t("alerting.overview.tab.overview"),
              to: "/alerting/rules/$ruleId",
              params: { ruleId: rule.id },
            },
            {
              key: "history",
              label: t("alerting.overview.tab.history"),
              to: "/alerting/rules/$ruleId/history",
              params: { ruleId: rule.id },
            },
          ]}
        />
        {status !== undefined && !status.enabled ? (
          <Notice role="status">
            {t(status.serverEnabled ? "alerting.off.org" : "alerting.off.server")}
          </Notice>
        ) : null}
        {rule.paused ? (
          <Notice
            tone="warning"
            actions={
              changeable ? (
                <Button size="small" onClick={() => !pause.isPending && pause.mutate(false)}>
                  {t("alerting.rules.menu.resume")}
                </Button>
              ) : undefined
            }
          >
            {t("alerting.overview.paused")}
          </Notice>
        ) : null}
        {rule.dataHidden ? <Notice>{t("alerting.dataHidden.note")}</Notice> : null}
        {/* The tab's content in its own box, as on every page with tabs. */}
        <div className="rule-overview__panel">{children}</div>
      </div>
      <ConfirmDialog
        open={deleting}
        title={t("alerting.rules.deleteTitle", { name: rule.name })}
        confirmLabel={t("alerting.rules.delete")}
        busy={remove.isPending}
        error={remove.isError ? alertingErrorText(t, remove.error) : null}
        onConfirm={() => remove.mutate()}
        onCancel={() => {
          setDeleting(false);
          remove.reset();
        }}
      >
        <p>
          {t("alerting.rules.deleteText", {
            count: instances,
            days: status?.limits.historyRetentionDays ?? 90,
          })}
        </p>
        <p className="rule-overview__muted">{t("alerting.rules.deleteHint")}</p>
      </ConfirmDialog>
      {/* On a phone the two main actions stand in the bar at the lower edge (frame 18). */}
      {phone && canWrite ? (
        <ActionBar label={t("alerting.overview.actions")}>{mainActions}</ActionBar>
      ) : null}
    </Page>
  );
}

/** The length of a source's name the sentence holds room for until it is known, in letters. */
const NAME_ROOM = 24;

/** The tab "Übersicht" (frame 11). */
function Overview({ rule }: { rule: Rule }) {
  const { t, language } = useI18n();
  const { orgId, canWrite } = useAlerting();
  const sources = useQuery({ ...datasourcesQuery(orgId), enabled: orgId !== "" });
  const points = useQuery({ ...contactPointsQuery(orgId), enabled: orgId !== "" });
  const activity = useQuery({
    queryKey: ruleKeys.activity(orgId, rule.id),
    queryFn: async ({ signal }) => {
      const to = Date.now();
      const from = to - OVERVIEW_HOURS * 3_600_000;
      const page = await fetchHistory(orgId, { ruleId: rule.id, from, to, limit: 200 }, signal);
      return { from, to, entries: page.items };
    },
    enabled: orgId !== "",
    staleTime: 10_000,
    refetchInterval: REFRESH_MS,
  });
  const source = sources.data?.find((item) => item.id === rule.datasourceId);
  const naming = awaitsFirstAnswer(sources);
  // Not in the list: gone, or closed to this person, which `dataHidden` says.
  const sourceName =
    source?.name ??
    t(
      sources.data === undefined || rule.dataHidden
        ? "alerting.overview.source"
        : "alerting.overview.sourceGone",
    );
  const fires = ruleSentenceParts(t, language, rule);
  const checksOf = (name: string) =>
    checkSentenceParts(t, {
      intervalSecs: rule.intervalSecs,
      rangeSecs: rule.rangeSecs,
      source: name,
      forSecs: rule.forSecs,
    });
  const checks = checksOf(sourceName);
  // The second sentence comes with the source's name. Its room is held from the start, for a name
  // of some length, so the states below stay where they are.
  const [heldRoom, setHeldRoom] = useState(false);
  if (naming && !heldRoom) setHeldRoom(true);
  const wide = checksOf("n".repeat(NAME_ROOM));
  const room = `${fillText(fires.template, fires.values)} ${fillText(wide.template, wide.values)}`;
  // The states and the last error come with the rule. What stands below the list of changes, which
  // is as long as what happened, waits for it.
  const listing = [activity, points].some(awaitsFirstAnswer);
  return (
    <div className="rule-overview__body">
      <div className="rule-overview__main">
        <p className="rule-overview__sentence" data-room={naming || heldRoom ? room : undefined}>
          <span>
            {fill(fires.template, fires.values, RULE_SENTENCE_STRONG)}{" "}
            {naming ? null : fill(checks.template, checks.values, CHECK_SENTENCE_STRONG)}
          </span>
        </p>
        {rule.lastError === null || rule.paused ? null : (
          <Notice tone="danger">
            {t("alerting.overview.lastError", {
              reason: evalErrorText(t, rule.lastError, rule.dataHidden),
            })}
          </Notice>
        )}
        <Instances rule={rule} activity={activity} canWrite={canWrite} language={language} />
        <Recent rule={rule} activity={activity} points={points.data ?? []} waiting={listing} />
        <Held until={!listing}>
          <WhereItGoes rule={rule} points={points} />
        </Held>
      </div>
      {/* Beside the rest on a wide page, where nothing pushes them (ruleOverview.css). */}
      <Held until={!listing} className="rule-overview__beside">
        <Facts rule={rule} sourceName={naming ? "–" : sourceName} />
      </Held>
    </div>
  );
}

type ActivityQuery = ReturnType<
  typeof useQuery<{ from: number; to: number; entries: HistoryEntry[] }>
>;

/** Each instance with its state, value and its last 24 hours as a strip, and "Stummschalten". */
function Instances({
  rule,
  activity,
  canWrite,
  language,
}: {
  rule: Rule;
  activity: ActivityQuery;
  canWrite: boolean;
  language: string;
}) {
  const { t, dateLocale, timeZone } = useI18n();
  const time = useAlertTime();
  const clock = dateTimeFormat(dateLocale, { timeStyle: "short", ...zoneOption(timeZone) });
  const hidden = rule.dataHidden;
  const instances = [...(rule.instances ?? [])].sort(
    (a, b) =>
      STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
      labelPairs(a.labels).join().localeCompare(labelPairs(b.labels).join()),
  );
  const firing = instances.filter((instance) => instance.state === "firing").length;
  const window = activity.data;
  const waiting = awaitsFirstAnswer(activity);
  const [opened] = useState(() => Date.now());
  const segments =
    window === undefined
      ? new Map<string, Segment[]>()
      : instanceSegments(window.entries, instances, window.from, window.to);
  const since = window?.from ?? (waiting ? opened - OVERVIEW_HOURS * 3_600_000 : undefined);
  const span =
    since === undefined ? undefined : t("alerting.overview.span", { from: time(since) });
  const head =
    instances.length === 0
      ? span
      : [t("alerting.overview.firingOf", { firing, total: instances.length }), span]
          .filter((part) => part !== undefined)
          .join(" · ");
  return (
    <Card
      title={t("alerting.overview.instances")}
      titleAs="h2"
      headerEnd={<span className="rule-overview__muted">{head}</span>}
    >
      {rule.paused || rule.state === null || instances.length === 0 ? (
        <p className="rule-overview__pad rule-overview__muted">
          {t(rule.paused ? "alerting.rules.noInstancesPaused" : "alerting.rules.noInstances")}
        </p>
      ) : (
        <TableScroll title={t("alerting.overview.instances")}>
          <Table stack className="rule-overview__instances">
            <TableHead>
              <TableRow>
                <TableHeader>{t("alerting.overview.col.instance")}</TableHeader>
                <TableHeader>{t("alerting.overview.col.state")}</TableHeader>
                <TableHeader>{t("alerting.overview.col.value")}</TableHeader>
                <TableHeader>{t("alerting.overview.col.day")}</TableHeader>
                {canWrite && !hidden ? (
                  <TableHeader actions>
                    <span className="visually-hidden">{t("alerting.overview.col.actions")}</span>
                  </TableHeader>
                ) : null}
              </TableRow>
            </TableHead>
            <TableBody>
              {instances.map((instance) => (
                <InstanceRow
                  key={instance.fingerprint}
                  rule={rule}
                  instance={instance}
                  segments={segments.get(instance.fingerprint)}
                  from={window?.from}
                  to={window?.to}
                  waiting={waiting}
                  canSilence={canWrite && !hidden}
                  language={language}
                  clock={(ms) => clock.format(ms)}
                  t={t}
                />
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      )}
    </Card>
  );
}

function InstanceRow({
  rule,
  instance,
  segments,
  from,
  to,
  waiting,
  canSilence,
  language,
  clock,
  t,
}: {
  rule: Rule;
  instance: Instance;
  segments: readonly Segment[] | undefined;
  from: number | undefined;
  to: number | undefined;
  /** The last day is on its way: the strip stands there empty. */
  waiting: boolean;
  canSilence: boolean;
  language: string;
  clock: (ms: number) => string;
  t: Translate;
}) {
  const hidden = rule.dataHidden;
  const pairs = labelPairs(instance.labels);
  const silenced = instance.silencedBy.length > 0 && instance.state === "firing";
  return (
    <TableRow>
      <TableCell>
        {hidden ? (
          <span className="rule-overview__muted">{t("alerting.dataHidden.labels")}</span>
        ) : pairs.length === 0 ? (
          <span className="rule-overview__muted rule-overview__whole">
            {t("alerting.preview.wholeRule")}
          </span>
        ) : (
          <LabelChips labels={instance.labels} />
        )}
      </TableCell>
      <TableCell label={t("alerting.overview.col.state")}>
        <StateLabel state={silenced ? "silenced" : instance.state} quiet />
      </TableCell>
      <TableCell label={t("alerting.overview.col.value")}>
        <span
          className={
            instance.lastError === null && !hidden && instance.lastValue !== null
              ? "rule-overview__value rule-overview__value--number"
              : "rule-overview__value"
          }
        >
          {instance.lastError !== null
            ? evalErrorText(t, instance.lastError, hidden)
            : hidden
              ? t("alerting.dataHidden.value")
              : instance.lastValue === null
                ? "–"
                : formatNumber(instance.lastValue, language)}
        </span>
      </TableCell>
      <TableCell label={t("alerting.overview.col.day")}>
        {waiting ? (
          <StateStrip className="rule-overview__strip" from={0} to={1} segments={[]} />
        ) : from === undefined || to === undefined || segments === undefined ? (
          <span className="rule-overview__muted">–</span>
        ) : (
          <StateStrip
            className="rule-overview__strip"
            from={from}
            to={to}
            segments={segments.map((segment) => ({
              from: segment.from,
              to: segment.to,
              tone: STATE_TONES[segment.state] === "none" ? "success" : STATE_TONES[segment.state],
              text: t("alerting.history.segment", {
                state: t(stateKey(segment.state)),
                from: clock(segment.from),
                to: clock(segment.to),
              }),
            }))}
          />
        )}
      </TableCell>
      {canSilence ? (
        <TableCell actions>
          <Link
            to="/alerting/silences"
            search={{ rule: rule.id, fingerprint: instance.fingerprint }}
            className={buttonClass({ variant: "ghost", size: "small" })}
            aria-label={t("alerting.rules.silenceInstance", {
              labels: pairs.join(", ") || rule.name,
            })}
          >
            <Icon name="bellOff" />
            {t("alerting.overview.silenceShort")}
          </Link>
        </TableCell>
      ) : null}
    </TableRow>
  );
}

/** "Zuletzt passiert": the last changes with what was delivered for them. */
function Recent({
  rule,
  activity,
  points,
  waiting,
}: {
  rule: Rule;
  activity: ActivityQuery;
  points: readonly ContactPoint[];
  /** The changes or the names of the contact points in them are on their way. */
  waiting: boolean;
}) {
  const { t, language } = useI18n();
  const time = useAlertTime();
  const pointName = new Map(points.map((point) => [point.id, point.name]));
  const recent = activity.data === undefined ? [] : recentActivity(activity.data.entries);
  // Only without a list: a refresh that fails later keeps the one on screen.
  const failure = loadFailure(activity);
  return (
    <Card
      title={t("alerting.overview.recent")}
      titleAs="h2"
      headerEnd={
        <Link
          to="/alerting/rules/$ruleId/history"
          params={{ ruleId: rule.id }}
          className="rule-overview__link"
        >
          {t("alerting.overview.allHistory")}
        </Link>
      }
    >
      {failure !== null ? (
        <div className="rule-overview__pad">
          <LoadFailedNotice text={t("alerting.overview.recentFailed")} failure={failure} />
        </div>
      ) : activity.data === undefined || waiting ? (
        <div className="rule-overview__pad">
          <Skeleton lines={3} />
        </div>
      ) : recent.length === 0 ? (
        <p className="rule-overview__pad rule-overview__muted">
          {t("alerting.overview.recentNone", { hours: OVERVIEW_HOURS })}
        </p>
      ) : (
        <List label={t("alerting.overview.recent")} flush>
          {recent.map((item) => {
            const change = item.change;
            const hidden = change?.dataHidden === true || rule.dataHidden;
            const labels = change === null ? "" : labelPairs(change.labels).join(", ");
            const value =
              change === null || change.value === null || hidden
                ? null
                : t("alerting.overview.value", { value: formatNumber(change.value, language) });
            const reason = change === null ? "" : detailText(t, change, pointName);
            const sent = item.deliveries.map((delivery) => detailText(t, delivery, pointName));
            return (
              <Row
                key={`${item.at}:${change?.id ?? item.deliveries[0]?.id ?? ""}`}
                leading={
                  <time className="rule-overview__time" dateTime={new Date(item.at).toISOString()}>
                    {time(item.at)}
                  </time>
                }
                title={
                  change === null ? (
                    t("alerting.overview.deliveryOnly")
                  ) : (
                    <span className="rule-overview__change">
                      {hidden ? (
                        <span className="rule-overview__muted">
                          {t("alerting.dataHidden.labels")}
                        </span>
                      ) : labels === "" ? null : (
                        <span className="rule-overview__labels" translate="no">
                          {labels}
                        </span>
                      )}
                      {change.fromState === null ? null : (
                        <StateLabel state={change.fromState} quiet />
                      )}
                      <span aria-hidden="true">→</span>
                      <span className="visually-hidden">{t("alerting.history.to")}</span>
                      {change.toState === null ? null : <StateLabel state={change.toState} quiet />}
                    </span>
                  )
                }
                meta={
                  [value, reason === "" ? null : reason, ...sent]
                    .filter((part) => part !== null)
                    .join(" · ") || undefined
                }
              />
            );
          })}
        </List>
      )}
    </Card>
  );
}

/** "Wohin es geht": the ways through the policies with their contact points, or direct. */
function WhereItGoes({
  rule,
  points,
}: {
  rule: Rule;
  points: UseQueryResult<readonly ContactPoint[]>;
}) {
  const { t } = useI18n();
  const failure = loadFailure(points);
  const names = (ids: readonly string[]) =>
    [...new Set(ids)]
      .flatMap((id) => {
        const point = points.data?.find((each) => each.id === id);
        return point === undefined
          ? []
          : [`${point.name} (${t(`alerting.contact.kind.${point.kind}`)})`];
      })
      .join(", ");
  const lines: string[] = [];
  if (rule.routing === "direct") {
    const to = names(rule.contactPointIds);
    lines.push(
      to === "" ? t("alerting.overview.directNone") : t("alerting.overview.direct", { to }),
    );
    lines.push(
      rule.reminderSecs === 0
        ? t("alerting.overview.reminderOff")
        : t("alerting.overview.reminder", { duration: durationText(t, rule.reminderSecs) }),
    );
  } else {
    const routes = rule.routes ?? [];
    if (routes.length === 0) lines.push(t("alerting.overview.wayUnknown"));
    for (const route of routes) {
      const path = route.path.map((step) => step.name).join(" › ");
      const to = route.delivers ? names(route.contactPointIds) : "";
      lines.push(
        to === ""
          ? t("alerting.overview.viaPolicyNone", { path })
          : t("alerting.overview.viaPolicy", { path, to }),
      );
    }
  }
  return (
    <Card title={t("alerting.overview.where")} titleAs="h2" padded>
      <div className="rule-overview__where">
        {/* Without the contact points the ways would read as if they led nowhere. */}
        {failure !== null ? (
          <LoadFailedNotice text={t("alerting.editor.contactPointsFailed")} failure={failure} />
        ) : points.data === undefined ? (
          <Skeleton lines={2} />
        ) : (
          lines.map((line) => <p key={line}>{line}</p>)
        )}
        {rule.routing === "direct" ? null : (
          <p>
            <Link to="/alerting/policies" search={{ check: rule.id }}>
              {t("alerting.overview.checkWay")}
            </Link>
          </p>
        )}
      </div>
    </Card>
  );
}

/** The rule's facts on the right: source, check, notify, without data, panel, runbook, changed. */
function Facts({ rule, sourceName }: { rule: Rule; sourceName: string }) {
  const { t } = useI18n();
  const { orgId } = useAlerting();
  const time = useAlertTime();
  const dashboard = useQuery({
    ...dashboardQuery(orgId, rule.dashboardId ?? ""),
    enabled: orgId !== "" && rule.dashboardId !== null,
  });
  const panel =
    rule.panelId === null
      ? undefined
      : dashboard.data?.model.panels.find((each) => each.id === rule.panelId);
  const facts: { key: string; label: string; value: ReactNode }[] = [
    { key: "source", label: t("alerting.overview.fact.source"), value: sourceName },
    {
      key: "check",
      label: t("alerting.overview.fact.check"),
      value: t("alerting.overview.fact.checkEvery", {
        interval: durationText(t, rule.intervalSecs),
        range: durationText(t, rule.rangeSecs),
      }),
    },
    {
      key: "notify",
      label: t("alerting.overview.fact.notify"),
      value:
        rule.forSecs === 0
          ? t("alerting.sentence.notifyNow")
          : t("alerting.sentence.notifyAfter", { for: durationText(t, rule.forSecs) }),
    },
    {
      key: "noData",
      label: t("alerting.overview.fact.noData"),
      value: t(noDataKey(rule.noDataState)),
    },
    {
      key: "onError",
      label: t("alerting.overview.fact.onError"),
      value: t(
        rule.errorState === "keep" ? "alerting.editor.errorKeep" : "alerting.editor.errorState",
      ),
    },
  ];
  if (rule.dashboardId !== null) {
    facts.push({
      key: "panel",
      label: t("alerting.overview.fact.panel"),
      value: (
        <Link
          to="/dashboards/$dashboardId"
          params={{ dashboardId: rule.dashboardId }}
          search={rule.panelId === null ? {} : { viewPanel: rule.panelId }}
        >
          {panel?.title ?? dashboard.data?.model.title ?? t("alerting.overview.fact.panelOpen")}
        </Link>
      ),
    });
  }
  if (rule.runbookUrl !== null) {
    facts.push({
      key: "runbook",
      label: t("alerting.overview.fact.runbook"),
      value: (
        <a href={rule.runbookUrl} target="_blank" rel="noreferrer noopener">
          {rule.runbookUrl.replace(/^https?:\/\//, "")}
        </a>
      ),
    });
  }
  facts.push({
    key: "changed",
    label: t("alerting.overview.fact.changed"),
    value: t("alerting.overview.fact.changedValue", {
      version: rule.version,
      name: rule.updatedByName ?? t("alerting.overview.someone"),
      at: time(rule.updatedAt),
    }),
  });
  return (
    <aside className="rule-overview__side" aria-label={t("alerting.overview.facts")}>
      <Card title={t("alerting.overview.facts")} titleAs="h2" padded>
        <dl className="rule-overview__facts">
          {facts.map((fact) => (
            <div key={fact.key} className="rule-overview__fact">
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </aside>
  );
}

function noDataKey(state: Rule["noDataState"]) {
  switch (state) {
    case "ok":
      return "alerting.editor.noDataOk" as const;
    case "firing":
      return "alerting.editor.noDataFiring" as const;
    default:
      return "alerting.editor.noDataState" as const;
  }
}
