import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { Button, buttonClass } from "../../components/Button";
import { ContextMenu, useRowContextMenu } from "../../components/ContextMenu";
import { ConfirmDialog } from "../../components/Dialog";
import { FieldError } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { ListSearch } from "../../components/ListToolbar";
import { Notice } from "../../components/Notice";
import { PageActions } from "../../components/Page";
import { Select } from "../../components/Select";
import { STACK_ROLES } from "../../components/stackTable";
import { TableScroll } from "../../components/Table";
import { Tag } from "../../components/Tag";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { switchOn } from "../../lib/switches";
import { showToast } from "../../lib/toasts";
import { datasourcesQuery } from "../datasources/api";
import { KindMark } from "../datasources/kindMarks";
import { isLocked, ManagedBadge, useManagedOf } from "../provisioning/Managed";
import {
  ALERTING_KEY,
  type AlertState,
  alertingSourcesQuery,
  contactPointsQuery,
  deleteRule,
  type Instance,
  type Rule,
  ruleQuery,
  rulesQuery,
  type Silence,
  setRulePaused,
  silencesQuery,
} from "./api";
import { routingAvailable } from "./policies";
import { RuleList } from "./RuleList";
import { RouteCell } from "./RuleRouting";
import { alertingErrorText, evalErrorText } from "./reasons";
import type { RulesSearch } from "./routes";
import {
  conditionText,
  durationText,
  formatNumber,
  labelPairs,
  reduceText,
  STATE_ORDER,
  scheduleText,
  silenceEnd,
  sortRules,
} from "./ruleModel";
import {
  AlertingLayout,
  LabelChips,
  StateLabel,
  stateKey,
  useAgo,
  useAlerting,
  useAlertTime,
  useShortEnd,
} from "./shared";

type Filter = AlertState | "paused" | "all";
const FILTERS: readonly Filter[] = ["all", ...STATE_ORDER, "paused"];

function matchesFilter(rule: Rule, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "paused") return rule.paused;
  return !rule.paused && rule.state === filter;
}

/**
 * "Alerting > Regeln" (board Alerting.dc.html, frames 1 to 3): the rules of the organization with
 * their state, shape, condition and interval, sorted by state and name; a rule opens to its
 * instances. Filters by state (toggle buttons), text and shape; the row menu holds the actions.
 */
export function RulesPage() {
  const { t, language } = useI18n();
  const search = useSearch({ from: "/_app/alerting" }) as RulesSearch;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgId, permissions, status, canWrite, canContacts } = useAlerting();
  // Rules a provisioning set manages: marked in the list, changed through their files.
  const managed = useManagedOf("alertRule");
  // With policies (0.7.2) the column says the way; before, how many contact points a rule has.
  const routingOn = routingAvailable(status);
  const readable = permissions.has("alerts:read");
  const rules = useQuery({ ...rulesQuery(orgId), enabled: readable && orgId !== "" });
  const sources = useQuery({ ...datasourcesQuery(orgId), enabled: orgId !== "" });
  const optedIn = useQuery({ ...alertingSourcesQuery(orgId), enabled: readable && orgId !== "" });
  const points = useQuery({ ...contactPointsQuery(orgId), enabled: readable && orgId !== "" });
  const [text, setText] = useState("");
  const [shape, setShape] = useState("all");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState<Rule | null>(null);
  const filter: Filter = search.state ?? "all";
  const activeSilences = useQuery({
    ...silencesQuery(orgId, "active"),
    enabled: readable && orgId !== "",
  });
  const announcement = useStateAnnouncement(rules.data, rules.dataUpdatedAt);

  const remove = useMutation({
    mutationFn: (rule: Rule) => deleteRule(orgId, rule.id),
    onSuccess: async (_, rule) => {
      setDeleting(null);
      showToast({ message: t("alerting.rules.deleted", { name: rule.name }) });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
    },
  });
  const pause = useMutation({
    mutationFn: ({ rule, paused }: { rule: Rule; paused: boolean }) =>
      setRulePaused(orgId, rule.id, paused),
    onSuccess: async (saved) => {
      showToast({
        message: t(saved.paused ? "alerting.rules.paused" : "alerting.rules.resumed", {
          name: saved.name,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
    },
    onError: (error) => showToast({ message: alertingErrorText(t, error), error: true }),
  });

  const all = rules.data ?? [];
  const sourceOf = new Map((sources.data ?? []).map((source) => [source.id, source]));
  const needle = text.trim().toLowerCase();
  const shown = sortRules(
    all.filter(
      (rule) =>
        matchesFilter(rule, filter) &&
        (search.source === undefined || rule.datasourceId === search.source) &&
        (shape === "all" || rule.reduce.shape === shape) &&
        (needle === "" ||
          rule.name.toLowerCase().includes(needle) ||
          labelPairs(rule.labels).some((pair) => pair.toLowerCase().includes(needle))),
    ),
  );
  const count = (f: Filter) => all.filter((rule) => matchesFilter(rule, f)).length;
  const ruleEntries = useRuleMenuEntries();
  const actionsOf = (rule: Rule): RuleMenuActions => ({
    canWrite,
    locked: isLocked(managed.get(rule.id)),
    onPause: (paused) => pause.mutate({ rule, paused }),
    onDelete: () => setDeleting(rule),
  });
  // A rule's "…" on a right click, a long press or the menu key (board ContextMenus086, frame 6).
  const rowMenu = useRowContextMenu((id) => {
    const rule = shown.find((each) => each.id === id);
    return rule === undefined
      ? null
      : { title: rule.name, entries: ruleEntries(rule, actionsOf(rule)) };
  });
  // Changes of state between two refreshes, said once per refresh (board frame 14).
  const live = (
    <p className="visually-hidden" role="status" aria-live="polite">
      {announcement}
    </p>
  );
  const lead = t("alerting.rules.lead");

  function toggle(id: string) {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  }

  const actions = canWrite ? (
    <PageActions>
      <Link
        to="/alerting/silences"
        search={{ create: true }}
        className={buttonClass({ variant: "secondary" })}
      >
        <Icon name="bellOff" />
        {t("alerting.silences.add")}
      </Link>
      <Link to="/alerting/rules/new" search={{}} className={buttonClass({ variant: "primary" })}>
        <Icon name="plus" />
        {t("alerting.rules.add")}
      </Link>
    </PageActions>
  ) : null;

  const deleteDialog = (
    <ConfirmDialog
      open={deleting !== null}
      title={t("alerting.rules.deleteTitle", { name: deleting?.name ?? "" })}
      confirmLabel={t("alerting.rules.delete")}
      busy={remove.isPending}
      error={remove.isError ? alertingErrorText(t, remove.error) : null}
      onConfirm={() => deleting !== null && remove.mutate(deleting)}
      onCancel={() => {
        setDeleting(null);
        remove.reset();
      }}
    >
      <p>
        {t("alerting.rules.deleteText", {
          count: Object.values(deleting?.instanceCounts ?? {}).reduce((a, b) => a + (b ?? 0), 0),
          days: status?.limits.historyRetentionDays ?? 90,
        })}
      </p>
      <p className="alert-muted">{t("alerting.rules.deleteHint")}</p>
    </ConfirmDialog>
  );

  if (switchOn("alerting")) {
    // The rebuilt list (board Redesign089, frame 10): "Stummschalten" moves to the instances, the
    // row menus and its own tab, so the header holds only "Neue Regel".
    const sourceName = search.source === undefined ? undefined : sourceOf.get(search.source)?.name;
    return (
      <AlertingLayout
        tab="rules"
        lead={t("alerting.rules.leadRedesign")}
        actions={
          canWrite ? (
            <PageActions>
              <Link
                to="/alerting/rules/new"
                search={{}}
                className={buttonClass({ variant: "primary" })}
              >
                <Icon name="plus" />
                {t("alerting.rules.add")}
              </Link>
            </PageActions>
          ) : null
        }
      >
        {live}
        <RuleList
          orgId={orgId}
          load={{
            pending: rules.isPending,
            error: rules.isError ? rules.error : null,
            retry: () => void rules.refetch(),
          }}
          total={all.length}
          shown={shown}
          filters={FILTERS}
          filter={filter}
          count={count}
          onFilter={(f) =>
            void navigate({
              to: "/alerting",
              search: { ...search, state: f === "all" ? undefined : f },
            })
          }
          text={text}
          onText={setText}
          onReset={() => {
            setText("");
            void navigate({ to: "/alerting", search: { ...search, state: undefined } });
          }}
          sourceNote={
            search.source === undefined ? null : (
              <Notice
                role="status"
                actions={
                  <Link
                    to="/alerting"
                    search={{ ...search, source: undefined }}
                    className={buttonClass({ variant: "secondary" })}
                  >
                    {t("alerting.rules.allSources")}
                  </Link>
                }
              >
                {t("alerting.rules.onSource", { name: sourceName ?? "" })}
              </Notice>
            )
          }
          canWrite={canWrite}
          canContacts={canContacts}
          sources={sourceOf}
          optedIn={optedIn.data}
          points={points.data}
          silences={activeSilences.data ?? []}
          managed={managed}
          entries={(rule) => ruleEntries(rule, actionsOf(rule))}
          rowMenu={rowMenu}
          menuLabel={(rule) => t("alerting.rules.menu.label", { name: rule.name })}
        />
        {deleteDialog}
      </AlertingLayout>
    );
  }

  if (rules.isSuccess && all.length === 0) {
    return (
      <AlertingLayout tab="rules" lead={lead} actions={actions}>
        {live}
        <section className="alert-card alert-empty" aria-labelledby="alert-empty-title">
          <h2 id="alert-empty-title" className="alert-empty__title">
            {t("alerting.empty.title")}
          </h2>
          <p className="alert-muted">{t("alerting.empty.text")}</p>
          <ol className="alert-empty__steps">
            <li>{t("alerting.empty.step1")}</li>
            <li>{t("alerting.empty.step2")}</li>
            <li>{t("alerting.empty.step3")}</li>
          </ol>
          {/* Secondary: the page header already holds the primary "Neue Regel" (UIP-19). */}
          {canWrite ? (
            <div className="alert-row-actions">
              <Link
                to="/alerting/rules/new"
                search={{}}
                className={buttonClass({ variant: "secondary" })}
              >
                <Icon name="plus" />
                {t("alerting.rules.add")}
              </Link>
            </div>
          ) : null}
          {optedIn.data !== undefined && optedIn.data.length === 0 ? (
            <p className="alert-note">
              {t("alerting.empty.noSource")}{" "}
              <Link to="/data-sources" search={{}}>
                {t("alerting.empty.toSources")}
              </Link>
            </p>
          ) : null}
        </section>
      </AlertingLayout>
    );
  }

  return (
    <AlertingLayout tab="rules" lead={lead} actions={actions}>
      {live}
      <div className="alert-toolbar">
        {/* biome-ignore lint/a11y/useSemanticElements: a row of toggle buttons, not a form's field set */}
        <div className="alert-filters" role="group" aria-label={t("alerting.rules.filterState")}>
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              className="alert-filter"
              aria-pressed={filter === f}
              onClick={() =>
                void navigate({
                  to: "/alerting",
                  search: { ...search, state: f === "all" ? undefined : f },
                })
              }
            >
              {f === "all" ? t("alerting.rules.filterAll") : <StateLabel state={f} quiet />}
              <span className="tabs__count">{count(f)}</span>
            </button>
          ))}
        </div>
        {/* The kit's search: its ring goes round the icon too (GS-2 of the glitch sweep). */}
        <ListSearch label={t("alerting.rules.search")} value={text} onChange={setText} />
        <Select
          value={shape}
          onChange={setShape}
          aria-label={t("alerting.rules.shapeFilter")}
          className="alert-shape-filter"
        >
          <option value="all">{t("alerting.rules.allShapes")}</option>
          <option value="frame">frame</option>
          <option value="documents">documents</option>
          <option value="graph">graph</option>
        </Select>
      </div>
      {search.source === undefined ? null : (
        <p className="alert-note">
          {t("alerting.rules.onSource", { name: sourceOf.get(search.source)?.name ?? "" })}{" "}
          <Link to="/alerting" search={{ ...search, source: undefined }}>
            {t("alerting.rules.allSources")}
          </Link>
        </p>
      )}
      {rules.isError ? (
        <FieldError announce={false}>{alertingErrorText(t, rules.error)}</FieldError>
      ) : null}
      <div className="alert-card alert-table-wrap">
        <TableScroll title={t("alerting.tab.rules")}>
          <ContextMenu {...rowMenu.props} />
          <table
            className="alert-table alert-table--stack alert-rules"
            {...STACK_ROLES.table}
            {...rowMenu.trigger}
          >
            <thead {...STACK_ROLES.rowgroup}>
              <tr {...STACK_ROLES.row}>
                <th scope="col" {...STACK_ROLES.columnheader}>
                  <span className="visually-hidden">{t("alerting.rules.column.expand")}</span>
                </th>
                <th scope="col" {...STACK_ROLES.columnheader}>
                  {t("alerting.rules.column.state")}
                </th>
                <th scope="col" {...STACK_ROLES.columnheader}>
                  {t("alerting.rules.column.rule")}
                </th>
                <th scope="col" className="alert-rules__wide" {...STACK_ROLES.columnheader}>
                  {t("alerting.rules.column.source")}
                </th>
                <th scope="col" className="alert-rules__wide" {...STACK_ROLES.columnheader}>
                  {t("alerting.rules.column.shape")}
                </th>
                <th scope="col" {...STACK_ROLES.columnheader}>
                  {t("alerting.rules.column.condition")}
                </th>
                <th scope="col" className="alert-rules__wide" {...STACK_ROLES.columnheader}>
                  {t("alerting.rules.column.interval")}
                </th>
                {routingOn ? (
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("alerting.routing.way")}
                  </th>
                ) : (
                  <th scope="col" className="alert-num" {...STACK_ROLES.columnheader}>
                    {t("alerting.rules.column.contactPoints")}
                  </th>
                )}
                <th scope="col" className="alert-rules__roomy" {...STACK_ROLES.columnheader}>
                  {t("alerting.rules.column.evaluated")}
                </th>
                <th scope="col" {...STACK_ROLES.columnheader}>
                  <span className="visually-hidden">{t("alerting.rules.column.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody {...STACK_ROLES.rowgroup}>
              {shown.map((rule) => {
                const expanded = open.has(rule.id);
                const source = sourceOf.get(rule.datasourceId);
                const schedule = scheduleText(t, rule.intervalSecs, rule.forSecs);
                return (
                  <Fragment key={rule.id}>
                    <tr
                      className={expanded ? "alert-table__open" : undefined}
                      {...STACK_ROLES.row}
                      {...rowMenu.row(rule.id)}
                    >
                      <td className="alert-table__tool" {...STACK_ROLES.cell}>
                        <Button
                          variant="ghost"
                          size="small"
                          className="alert-expand"
                          aria-expanded={expanded}
                          aria-label={t("alerting.rules.instancesOf", { name: rule.name })}
                          title={t("alerting.rules.instances")}
                          onClick={() => toggle(rule.id)}
                        >
                          <Icon name="chevron" />
                        </Button>
                      </td>
                      <td className="alert-table__lead" {...STACK_ROLES.cell}>
                        <RuleState rule={rule} silences={activeSilences.data ?? []} />
                        {/* With the least room, when it was last evaluated stands under the state. */}
                        {rule.paused || rule.lastEvaluatedAt !== null ? (
                          <span className="alert-sub alert-rules__fold-tight">
                            <Evaluated rule={rule} />
                          </span>
                        ) : null}
                      </td>
                      <td className="alert-rules__name" {...STACK_ROLES.cell}>
                        <Link
                          to="/alerting/rules/$ruleId"
                          params={{ ruleId: rule.id }}
                          className="alert-rule-name"
                        >
                          {rule.name}
                        </Link>
                        <ManagedBadge record={managed.get(rule.id)} name={rule.name} compact />
                        <LabelChips labels={rule.labels} />
                        {/* Below the wide layout the data source and the shape stand here. */}
                        <span className="alert-sub alert-rules__fold">
                          {source === undefined ? null : (
                            <span className="alert-source" title={source.name}>
                              <KindMark kind={source.kind} small name={source.name} />
                              <span className="alert-source__name">{source.name}</span>
                            </span>
                          )}
                          <Tag mono>{rule.reduce.shape}</Tag>
                        </span>
                      </td>
                      <td className="alert-rules__wide" {...STACK_ROLES.cell}>
                        {source === undefined ? (
                          <span className="alert-muted">–</span>
                        ) : (
                          <span className="alert-source">
                            <KindMark kind={source.kind} small name={source.name} />
                            {source.name}
                          </span>
                        )}
                      </td>
                      <td className="alert-rules__wide" {...STACK_ROLES.cell}>
                        <Tag mono>{rule.reduce.shape}</Tag>
                      </td>
                      <td className="alert-rules__condition" {...STACK_ROLES.cell}>
                        <span className="alert-mono-cell">
                          {reduceText(t, rule.reduce, language)}{" "}
                          {conditionText(t, rule.condition, language)}
                        </span>
                        {/* And the interval under the condition. */}
                        <span className="alert-sub alert-rules__fold alert-nowrap">{schedule}</span>
                      </td>
                      <td className="alert-rules__wide alert-nowrap" {...STACK_ROLES.cell}>
                        {schedule}
                      </td>
                      {routingOn ? (
                        <td {...STACK_ROLES.cell} data-label={t("alerting.routing.way")}>
                          <RouteCell rule={rule} />
                        </td>
                      ) : (
                        <td
                          className="alert-num"
                          {...STACK_ROLES.cell}
                          data-label={t("alerting.rules.column.contactPoints")}
                        >
                          {rule.contactPointIds.length}
                        </td>
                      )}
                      <td className="alert-rules__roomy" {...STACK_ROLES.cell}>
                        <Evaluated rule={rule} />
                      </td>
                      <td
                        className="alert-table__tool alert-table__tool--end"
                        {...STACK_ROLES.cell}
                      >
                        <RuleMenu rule={rule} {...actionsOf(rule)} />
                      </td>
                    </tr>
                    {expanded ? (
                      <tr className="alert-table__sub" {...STACK_ROLES.row}>
                        <td className="alert-table__gap" {...STACK_ROLES.cell} />
                        <td colSpan={9} {...STACK_ROLES.cell}>
                          <Instances orgId={orgId} rule={rule} canWrite={canWrite} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {rules.isSuccess && shown.length === 0 ? (
            <p className="alert-muted alert-pad">{t("alerting.rules.noMatch")}</p>
          ) : null}
        </TableScroll>
      </div>
      <p className="alert-hint">
        {t(canWrite ? "alerting.rules.footer" : "alerting.rules.footerReadOnly")}
      </p>
      {deleteDialog}
    </AlertingLayout>
  );
}

/** The rule's state with the line under it: how many series fire, or since when. */
function RuleState({ rule, silences }: { rule: Rule; silences: readonly Silence[] }) {
  const { t } = useI18n();
  const time = useAlertTime();
  const end = useShortEnd();
  // A silence for the rule as a whole (its name and its own labels) shows under its state.
  const until = silenceEnd(silences, rule.name, rule.labels);
  if (rule.paused) {
    return <StateLabel state="paused" />;
  }
  if (rule.state === null) {
    return <span className="alert-muted">{t("alerting.rules.notEvaluated")}</span>;
  }
  const total = Object.values(rule.instanceCounts).reduce((a, b) => a + (b ?? 0), 0);
  const firing = rule.instanceCounts.firing ?? 0;
  return (
    <span className="alert-state-cell">
      <StateLabel state={rule.state} />
      {total > 1 && firing > 0 ? (
        <span className="alert-sub">{t("alerting.rules.seriesFiring", { firing, total })}</span>
      ) : null}
      {until === null ? null : (
        // The time on the same day, the day alone on another: a column no wider at midnight
        // than at noon. The full moment is read out, and shown as the title on pointing.
        <span
          className="alert-sub alert-nowrap"
          title={t("alerting.rules.silencedUntil", { at: time(until) })}
        >
          <time dateTime={new Date(until).toISOString()} aria-hidden="true">
            {t("alerting.rules.silencedUntil", { at: end(until) })}
          </time>
          <span className="visually-hidden">
            {t("alerting.rules.silencedUntil", { at: time(until) })}
          </span>
        </span>
      )}
    </span>
  );
}

function Evaluated({ rule }: { rule: Rule }) {
  const { t } = useI18n();
  const ago = useAgo();
  if (rule.paused) {
    return (
      <span className="alert-muted">
        {t("alerting.rules.pausedBy", { name: rule.updatedByName ?? "" })}
      </span>
    );
  }
  if (rule.lastEvaluatedAt === null) {
    return <span className="alert-muted">–</span>;
  }
  return (
    <span className="alert-state-cell">
      <span className="alert-nowrap">{ago(rule.lastEvaluatedAt)}</span>
      {rule.lastError === null ? null : (
        <span className="alert-sub alert-sub--warn">
          {evalErrorText(t, rule.lastError, rule.dataHidden)}
        </span>
      )}
      {rule.skippedEvaluations > 0 ? (
        <span className="alert-sub">
          {t("alerting.rules.skipped", { count: rule.skippedEvaluations })}
        </span>
      ) : null}
    </span>
  );
}

interface RuleMenuActions {
  canWrite: boolean;
  /** Managed by files and not unlocked: it opens read-only; a copy, pausing and silences stay. */
  locked: boolean;
  onPause: (paused: boolean) => void;
  onDelete: () => void;
}

/** The entries of a rule's menu: its "…" and its context menu show the same. */
function useRuleMenuEntries() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    rule: Rule,
    { canWrite, locked, onPause, onDelete }: RuleMenuActions,
  ): ToolbarMenuEntry[] => {
    const entries: ToolbarMenuEntry[] = [];
    // With the alerting switch on a rule opens to its overview; the editor and its history have
    // their own addresses (board Redesign089, D9).
    const overview = switchOn("alerting");
    const edit = () =>
      void (overview
        ? navigate({ to: "/alerting/rules/$ruleId/edit", params: { ruleId: rule.id } })
        : navigate({ to: "/alerting/rules/$ruleId", params: { ruleId: rule.id } }));
    // A rule whose data source the person may neither read nor query cannot be changed, paused or
    // deleted by them (alerts.datasource_forbidden): only open, silence and history are offered.
    const changeable = canWrite && !rule.queryHidden;
    if (changeable) {
      entries.push(
        locked
          ? {
              key: "open",
              label: t("alerting.rules.menu.open"),
              icon: "eye",
              onSelect: () =>
                void navigate({ to: "/alerting/rules/$ruleId", params: { ruleId: rule.id } }),
            }
          : {
              key: "edit",
              label: t("alerting.rules.menu.edit"),
              icon: "edit",
              onSelect: edit,
            },
        {
          key: "duplicate",
          label: t("alerting.rules.menu.duplicate"),
          icon: "copy",
          onSelect: () => void navigate({ to: "/alerting/rules/new", search: { from: rule.id } }),
        },
        {
          key: "pause",
          label: t(rule.paused ? "alerting.rules.menu.resume" : "alerting.rules.menu.pause"),
          onSelect: () => onPause(!rule.paused),
        },
      );
    } else {
      entries.push({
        key: "open",
        label: t("alerting.rules.menu.open"),
        icon: "eye",
        onSelect: () =>
          void navigate({ to: "/alerting/rules/$ruleId", params: { ruleId: rule.id } }),
      });
    }
    if (canWrite) {
      entries.push({
        key: "silence",
        label: t("alerting.rules.menu.silence"),
        icon: "bellOff",
        onSelect: () => void navigate({ to: "/alerting/silences", search: { rule: rule.id } }),
      });
    }
    entries.push({
      key: "history",
      label: t("alerting.rules.menu.history"),
      icon: "history",
      onSelect: () =>
        void (overview
          ? navigate({ to: "/alerting/rules/$ruleId/history", params: { ruleId: rule.id } })
          : navigate({ to: "/alerting/history", search: { rule: rule.id } })),
    });
    if (rule.dashboardId !== null) {
      const dashboardId = rule.dashboardId;
      entries.push({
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
      entries.push(
        { kind: "separator", key: "sep" },
        {
          key: "delete",
          label: t("alerting.rules.menu.delete"),
          icon: "trash",
          danger: true,
          onSelect: onDelete,
        },
      );
    }
    return entries;
  };
}

function RuleMenu({ rule, ...actions }: RuleMenuActions & { rule: Rule }) {
  const { t } = useI18n();
  const entries = useRuleMenuEntries()(rule, actions);
  return (
    <ToolbarMenu
      label={t("alerting.rules.menu.label", { name: rule.name })}
      icon="more"
      entries={entries}
    />
  );
}

/** The instances of an opened rule: one row per series with its value, since when, and silencing. */
function Instances({ orgId, rule, canWrite }: { orgId: string; rule: Rule; canWrite: boolean }) {
  const { t, language } = useI18n();
  const detail = useQuery(ruleQuery(orgId, rule.id));
  const time = useAlertTime();
  if (detail.isPending) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  if (detail.isError) {
    return <FieldError announce={false}>{alertingErrorText(t, detail.error)}</FieldError>;
  }
  const instances = [...(detail.data.instances ?? [])].sort(
    (a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state),
  );
  const hidden = detail.data.dataHidden;
  if (instances.length === 0) {
    return (
      <p className="alert-muted">
        {t(rule.paused ? "alerting.rules.noInstancesPaused" : "alerting.rules.noInstances")}
      </p>
    );
  }
  return (
    <>
      {hidden ? <p className="alert-note">{t("alerting.dataHidden.note")}</p> : null}
      <ul
        className="alert-instances"
        aria-label={t("alerting.rules.instancesOf", { name: rule.name })}
      >
        {instances.map((instance) => (
          <li key={instance.fingerprint} className="alert-instance">
            <StateLabel
              state={
                instance.silencedBy.length > 0 && instance.state === "firing"
                  ? "silenced"
                  : instance.state
              }
            />
            {hidden ? (
              <span className="alert-muted">{t("alerting.dataHidden.labels")}</span>
            ) : (
              <LabelChips labels={instance.labels} />
            )}
            <span className="alert-mono-cell">
              {instance.lastError !== null
                ? evalErrorText(t, instance.lastError, hidden)
                : hidden
                  ? t("alerting.dataHidden.value")
                  : instance.lastValue === null
                    ? "–"
                    : `${rule.reduce.shape === "frame" ? `${rule.reduce.function} ` : ""}${formatNumber(instance.lastValue, language)} · ${t("alerting.rules.conditionShort", { condition: conditionText(t, rule.condition, language) })}`}
            </span>
            <span className="alert-muted">{sinceText(t, instance, rule, time)}</span>
            {/* A hidden instance has no labels a silence could name; the rule's own silence is above. */}
            {canWrite && !hidden ? (
              <Link
                to="/alerting/silences"
                search={{ rule: rule.id, fingerprint: instance.fingerprint }}
                className={buttonClass({ variant: "ghost", size: "small" })}
                aria-label={t("alerting.rules.silenceInstance", {
                  labels: labelPairs(instance.labels).join(", ") || rule.name,
                })}
              >
                <Icon name="bellOff" />
                {t("alerting.rules.silence")}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function sinceText(
  t: ReturnType<typeof useI18n>["t"],
  instance: Instance,
  rule: Rule,
  time: (ms: number) => string,
): string {
  if (instance.state === "pending" && instance.pendingSince !== null) {
    return t("alerting.rules.pendingUntil", {
      since: time(instance.pendingSince),
      at: time(instance.pendingSince + rule.forSecs * 1000),
    });
  }
  const minutes = Math.max(0, Math.round((Date.now() - instance.stateSince) / 60_000));
  return instance.state === "ok"
    ? t("alerting.rules.since", { since: time(instance.stateSince) })
    : t("alerting.rules.sinceFor", {
        since: time(instance.stateSince),
        duration: durationText(t, Math.max(60, minutes * 60)),
      });
}

/**
 * The words for rules whose state changed since the list was last read, at most once per
 * refresh: "„Lager-API Latenz p95“: Feuert". Empty on the first read and without changes.
 */
function useStateAnnouncement(rules: readonly Rule[] | undefined, at: number): string {
  const { t } = useI18n();
  const [seen, setSeen] = useState<{ at: number; states: ReadonlyMap<string, string> } | null>(
    null,
  );
  const [text, setText] = useState("");
  if (rules !== undefined && seen?.at !== at) {
    const states = new Map(rules.map((rule) => [rule.id, rule.paused ? "" : (rule.state ?? "")]));
    if (seen !== null) {
      const changed = rules.filter(
        (rule) =>
          !rule.paused &&
          rule.state !== null &&
          seen.states.has(rule.id) &&
          seen.states.get(rule.id) !== rule.state,
      );
      setText(
        changed.length === 0
          ? ""
          : changed
              .map((rule) =>
                t("alerting.rules.changed", {
                  name: rule.name,
                  state: t(stateKey(rule.state ?? "ok")),
                }),
              )
              .join("; "),
      );
    }
    setSeen({ at, states });
  }
  return text;
}
