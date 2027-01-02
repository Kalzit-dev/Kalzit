import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, memo, type ReactNode, useEffect, useRef, useState } from "react";
import type { Provisioned } from "../../api/generated/shapes";
import { Button, buttonClass } from "../../components/Button";
import { Card } from "../../components/Card";
import { ContextMenu, type useRowContextMenu } from "../../components/ContextMenu";
import { CutText } from "../../components/CutText";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { List, Row } from "../../components/List";
import { useListRoom } from "../../components/ListArea";
import { FilterSheet, ListSearch, ListToolbar } from "../../components/ListToolbar";
import { Notice } from "../../components/Notice";
import { Skeleton } from "../../components/Skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "../../components/Table";
import { Tag } from "../../components/Tag";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { usePhone } from "../../styles/breakpoints";
import { ManagedBadge, type useManagedOf } from "../provisioning/Managed";
import {
  type AlertingSource,
  type AlertState,
  type ContactPoint,
  REFRESH_MS,
  type Rule,
  ruleQuery,
  type Silence,
} from "./api";
import { alertingErrorText, evalErrorText } from "./reasons";
import {
  durationText,
  formatNumber,
  labelPairs,
  STATE_ORDER,
  scheduleText,
  silenceEnd,
} from "./ruleModel";
import { listSentence } from "./sentence";
import { LabelChips, StateLabel, stateKey, useAgo, useAlertTime, useShortEnd } from "./shared";
import "./ruleList.css";

export type RuleFilter = AlertState | "paused" | "all";

export interface RuleListProps {
  orgId: string;
  /** The state of the list's request. */
  load: { pending: boolean; error: unknown; retry: () => void };
  /** Every rule of the organization (on one data source with `source=`), before search and filter. */
  total: number;
  shown: readonly Rule[];
  filters: readonly RuleFilter[];
  filter: RuleFilter;
  count: (filter: RuleFilter) => number;
  onFilter: (filter: RuleFilter) => void;
  text: string;
  onText: (text: string) => void;
  /** Back to all rules: no state, no text. */
  onReset: () => void;
  /** The note over the list when it shows one data source's rules. */
  sourceNote: ReactNode;
  canWrite: boolean;
  canContacts: boolean;
  /** The data sources by id, for the source's name in a rule's sentence. */
  sources: ReadonlyMap<string, { name: string }>;
  /** The sources opted in for alerting; undefined while loading. */
  optedIn: readonly AlertingSource[] | undefined;
  /** The contact points; undefined while loading. */
  points: readonly ContactPoint[] | undefined;
  silences: readonly Silence[];
  managed: ReturnType<typeof useManagedOf>;
  /** Stays the same function while the data changes, so rows that did not change are not drawn. */
  entries: (rule: Rule, record: Provisioned | undefined) => ToolbarMenuEntry[];
  rowMenu: ReturnType<typeof useRowContextMenu>;
}

/**
 * What a row says next to its rule, worked out in the list: the clock and the other requests of
 * the page change these words, and a row is drawn again only when one of its own changed.
 */
interface RowTexts {
  /** The name of the rule's data source; undefined while the sources load. */
  source: string | undefined;
  /** The names of the contact points the rule notifies. */
  to: string;
  since: string | null;
  /** When a pending rule fires at the earliest. */
  firesAt: string | null;
  /** How long a firing or failing rule has been so. */
  lasting: string | null;
  checked: string | null;
  silencedUntil: number | null;
  /** When the rule was last changed. */
  changed: string;
  /** The end of the silence, short and in full. */
  silenceEnd: string;
  silenceEndFull: string;
}

interface RowProps extends RowTexts {
  rule: Rule;
  record: Provisioned | undefined;
  entries: RuleListProps["entries"];
  menuOpen: boolean;
}

function useRowTexts({ sources, points, silences }: RuleListProps): (rule: Rule) => RowTexts {
  const { t } = useI18n();
  const time = useAlertTime();
  const end = useShortEnd();
  const ago = useAgo();
  const pointName = new Map((points ?? []).map((point) => [point.id, point.name]));
  return (rule) => {
    const since = stateSince(rule);
    const until = silenceEnd(silences, rule.name, rule.labels);
    const ids =
      rule.routing === "direct"
        ? rule.contactPointIds
        : (rule.routes ?? []).flatMap((route) => (route.delivers ? route.contactPointIds : []));
    return {
      source: sources.get(rule.datasourceId)?.name,
      to: [...new Set(ids)].flatMap((id) => pointName.get(id) ?? []).join(", "),
      since: since === null ? null : time(since.since),
      firesAt: since === null || since.firesAt === null ? null : time(since.firesAt),
      lasting:
        since !== null && (rule.state === "firing" || rule.state === "error")
          ? durationText(t, Math.max(60, Math.round((Date.now() - since.since) / 60_000) * 60))
          : null,
      checked: rule.lastEvaluatedAt === null ? null : ago(rule.lastEvaluatedAt),
      changed: time(rule.updatedAt),
      silencedUntil: until,
      silenceEnd: until === null ? "" : end(until),
      silenceEndFull: until === null ? "" : time(until),
    };
  };
}

/** The attributes that make a row the target of the list's context menu (useRowContextMenu). */
const menuRow = (id: string, open: boolean) => ({
  "data-menu-row": id,
  "data-menu-open": open ? "" : undefined,
});

/**
 * The rule list when the alerting switch is on (board Redesign089, frame 10 and the list states
 * of frame 17, D8): four columns, state, rule, since and checked; under a rule's name the rule as
 * a sentence with its data source, then where it notifies (the policy and the contact points, or
 * "direkt"); an error says its reason in the row. A rule opens to its instances, each with
 * "Stummschalten". The page (RulesPage) keeps the data, the filters, the row menu and its
 * dialogs; this draws them.
 */
export function RuleList(props: RuleListProps) {
  const { t } = useI18n();
  const { load, total, shown } = props;
  const phone = usePhone();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const texts = useRowTexts(props);
  const named = namesSources(props);
  const rowOf = (rule: Rule): RowProps => ({
    ...texts(rule),
    rule,
    record: props.managed.get(rule.id),
    entries: props.entries,
    menuOpen: props.rowMenu.row(rule.id)["data-menu-open"] !== undefined,
  });
  const search = (
    <ListSearch label={t("alerting.rules.search")} value={props.text} onChange={props.onText} />
  );
  const states = (
    // biome-ignore lint/a11y/useSemanticElements: a row of toggle buttons, not a form's field set
    <div className="rule-list__filters" role="group" aria-label={t("alerting.rules.filterState")}>
      {props.filters.map((filter) => (
        <Tag
          key={filter}
          selected={props.filter === filter}
          onToggle={(on) => props.onFilter(on ? filter : "all")}
        >
          {filter === "all" ? t("alerting.rules.filterAll") : <StateLabel state={filter} quiet />}{" "}
          <span className="rule-list__count">{props.count(filter)}</span>
        </Tag>
      ))}
    </div>
  );
  // On a phone the states wait behind "Filter", so the rules start higher (phone audit D5, M-9).
  const toolbar = phone ? (
    <div className="rule-list__find">
      {search}
      <FilterSheet
        className="rule-list__filter-button"
        count={props.filter === "all" ? 0 : 1}
        chosen={props.filter === "all" ? undefined : t(stateKey(props.filter))}
        onReset={() => props.onFilter("all")}
      >
        {states}
      </FilterSheet>
    </div>
  ) : (
    <ListToolbar>
      {search}
      {states}
    </ListToolbar>
  );

  if (load.error !== null && load.error !== undefined) {
    return (
      <EmptyState
        icon="alert"
        title={t("alerting.list.loadFailed")}
        action={{ label: t("common.retry"), onClick: load.retry }}
      >
        {`${alertingErrorText(t, load.error)} ${t("alerting.list.keepChecking")}`}
      </EmptyState>
    );
  }
  if (load.pending) {
    return (
      <div className="rule-list" aria-busy="true">
        {toolbar}
        <div className="rule-list__loading">
          <Skeleton lines={4} />
        </div>
      </div>
    );
  }
  if (total === 0) {
    return <FirstSteps {...props} />;
  }
  const hidden = shown.some((rule) => rule.dataHidden);
  return (
    <div className="rule-list">
      {props.canWrite ? null : <Notice role="status">{t("alerting.list.readOnly")}</Notice>}
      {props.optedIn !== undefined && props.optedIn.length === 0 ? <NoSourceNote /> : null}
      {toolbar}
      {props.sourceNote}
      {hidden ? <Notice>{t("alerting.list.hiddenNote")}</Notice> : null}
      {shown.length === 0 ? (
        <p className="rule-list__none">
          {t("alerting.rules.noMatch")}{" "}
          <Button variant="link" onClick={props.onReset}>
            {t("alerting.list.reset")}
          </Button>
        </p>
      ) : phone ? (
        <>
          <ContextMenu {...props.rowMenu.props} />
          <List label={t("alerting.tab.rules")} {...props.rowMenu.trigger}>
            {shown.map((rule) => (
              <PhoneRuleRow key={rule.id} {...rowOf(rule)} />
            ))}
          </List>
        </>
      ) : (
        <TableScroll title={t("alerting.tab.rules")}>
          <ContextMenu {...props.rowMenu.props} />
          <Table stack shared className="rule-list__table" {...props.rowMenu.trigger}>
            <TableHead>
              <TableRow>
                <TableHeader share="fit">
                  <span className="visually-hidden">{t("alerting.rules.column.expand")}</span>
                </TableHeader>
                <TableHeader>{t("alerting.rules.column.state")}</TableHeader>
                <TableHeader share="name">{t("alerting.rules.column.rule")}</TableHeader>
                {/* Only when at least one source is known to this person. */}
                {named ? (
                  <TableHeader step={2}>{t("alerting.rules.column.source")}</TableHeader>
                ) : null}
                <TableHeader step={2}>{t("alerting.rules.column.interval")}</TableHeader>
                <TableHeader>{t("alerting.list.col.since")}</TableHeader>
                <TableHeader>{t("alerting.list.col.checked")}</TableHeader>
                <TableHeader step={3}>{t("alerting.list.col.changed")}</TableHeader>
                <TableHeader step={3}>{t("alerting.list.col.changedBy")}</TableHeader>
                <TableHeader actions>
                  <span className="visually-hidden">{t("alerting.rules.column.actions")}</span>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((rule) => (
                <RuleRow
                  key={rule.id}
                  {...rowOf(rule)}
                  orgId={props.orgId}
                  canWrite={props.canWrite}
                  named={named}
                  expanded={open.has(rule.id)}
                  onToggle={toggle}
                />
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      )}
    </div>
  );
}

/**
 * The rule's detail with its instances, only for an opened row: the "since" column comes with the
 * list. It is read again with the list (for a silence, which changes nothing in the row) and at
 * once when the row above it changed, so both say the same. One try: a failure says so quietly
 * while there is nothing to show.
 */
function useRuleDetail(orgId: string, rule: Rule, wanted: boolean) {
  const detail = useQuery({
    ...ruleQuery(orgId, rule.id),
    enabled: wanted && orgId !== "",
    // As fresh as the list it stands in.
    staleTime: 10_000,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
  const { refetch } = detail;
  const row = `${rule.version}:${rule.state}:${JSON.stringify(rule.instanceCounts)}`;
  const read = useRef(row);
  useEffect(() => {
    if (read.current === row) return;
    read.current = row;
    if (wanted) void refetch();
  }, [row, wanted, refetch]);
  return detail;
}

/**
 * Since when the rule is in its state (the server's earliest instance in it); for a pending rule
 * also when it fires at the earliest. Null without a state or a time.
 */
export function stateSince(
  rule: Pick<Rule, "state" | "forSecs" | "stateSince" | "pendingSince">,
): { since: number; firesAt: number | null } | null {
  if (rule.state === null || rule.stateSince === undefined || rule.stateSince === null) {
    return null;
  }
  const pending = rule.state === "pending" ? (rule.pendingSince ?? null) : null;
  return {
    since: rule.stateSince,
    firesAt: pending === null ? null : pending + rule.forSecs * 1000,
  };
}

/** Whether this person may see the name of the source of at least one rule. */
function namesSources({ shown, sources }: Pick<RuleListProps, "shown" | "sources">): boolean {
  return shown.some((rule) => sources.has(rule.datasourceId));
}

/** One rule. In a long list only the rows whose rule or words changed are drawn again. */
const RuleRow = memo(function RuleRow({
  rule,
  expanded,
  onToggle,
  orgId,
  canWrite,
  record,
  entries,
  menuOpen,
  named,
  ...texts
}: RowProps & {
  orgId: string;
  canWrite: boolean;
  /** Whether the source has a column of its own where there is room. */
  named: boolean;
  expanded: boolean;
  onToggle: (id: string) => void;
}) {
  const { t, language } = useI18n();
  const { source, since, firesAt, lasting, checked, changed } = texts;
  const sentence = listSentence(t, language, rule);
  const room = useListRoom();
  const columns = 6 + (room >= 2 ? (named ? 2 : 1) : 0) + (room >= 3 ? 2 : 0);
  const instancesId = `rule-instances-${rule.id}`;
  return (
    <Fragment>
      <TableRow {...menuRow(rule.id, menuOpen)}>
        <TableCell>
          <IconButton
            icon="chevron"
            tipAlign="start"
            className="rule-list__expand"
            label={t("alerting.rules.instancesOf", { name: rule.name })}
            aria-expanded={expanded}
            aria-controls={expanded ? instancesId : undefined}
            onClick={() => onToggle(rule.id)}
          />
        </TableCell>
        <TableCell label={t("alerting.rules.column.state")}>
          <RuleState rule={rule} {...texts} />
        </TableCell>
        <TableCell>
          <span className="rule-list__title">
            <Link to="/alerting/rules/$ruleId" params={{ ruleId: rule.id }}>
              {rule.name}
            </Link>
            <ManagedBadge record={record} name={rule.name} compact />
            <LabelChips labels={rule.labels} />
          </span>
          <CutText
            className="rule-list__sub"
            text={source === undefined || room >= 2 ? sentence : `${sentence} · ${source}`}
          />
          <RouteLine rule={rule} to={texts.to} />
          {rule.lastError === null || rule.paused ? null : (
            <span className="rule-list__problem">
              {evalErrorText(t, rule.lastError, rule.dataHidden)}
            </span>
          )}
        </TableCell>
        {named ? <TableCell step={2}>{source}</TableCell> : null}
        <TableCell step={2}>{scheduleText(t, rule.intervalSecs, rule.forSecs)}</TableCell>
        <TableCell label={t("alerting.list.col.since")}>
          {rule.paused ? (
            <span className="rule-list__sub">
              {t("alerting.rules.pausedBy", { name: rule.updatedByName ?? "" })}
            </span>
          ) : rule.state === null ? (
            <span className="rule-list__sub">–</span>
          ) : since === null ? (
            <span className="rule-list__sub">{t("alerting.list.unavailable")}</span>
          ) : (
            <span className="rule-list__lines">
              <span>{t("alerting.rules.since", { since })}</span>
              {firesAt !== null ? (
                <span className="rule-list__sub">
                  {t("alerting.list.firesAt", { at: firesAt })}
                </span>
              ) : lasting !== null ? (
                <span className="rule-list__sub">{lasting}</span>
              ) : null}
            </span>
          )}
        </TableCell>
        <TableCell label={t("alerting.list.col.checked")}>
          {rule.paused || checked === null ? (
            <span className="rule-list__sub">–</span>
          ) : (
            <span className="rule-list__lines">
              <span>{checked}</span>
              {rule.skippedEvaluations > 0 ? (
                <span className="rule-list__sub">
                  {rule.skippedEvaluations === 1
                    ? t("alerting.rules.skippedOne")
                    : t("alerting.rules.skipped", { count: rule.skippedEvaluations })}
                </span>
              ) : null}
            </span>
          )}
        </TableCell>
        <TableCell step={3}>{changed}</TableCell>
        <TableCell step={3}>{rule.updatedByName ?? "–"}</TableCell>
        <TableCell actions>
          <ToolbarMenu
            label={t("alerting.rules.menu.label", { name: rule.name })}
            icon="more"
            entries={entries(rule, record)}
          />
        </TableCell>
      </TableRow>
      {expanded ? (
        <TableRow>
          <TableCell colSpan={columns} id={instancesId}>
            <Instances orgId={orgId} rule={rule} canWrite={canWrite} language={language} />
          </TableCell>
        </TableRow>
      ) : null}
    </Fragment>
  );
});

/**
 * A rule on a phone (board Redesign089, frame 18): one column, the state and since when on top,
 * the name under it and then the rule as a sentence, or the reason of an error; how many series
 * fire, until when it is silenced and when a pending rule fires go before the sentence. The name
 * opens the overview, and the touch on the row's text does too; the menu stays at the end.
 */
const PhoneRuleRow = memo(function PhoneRuleRow({
  rule,
  record,
  entries,
  menuOpen,
  since,
  firesAt,
  silencedUntil,
  silenceEnd: end,
}: RowProps) {
  const { t, language } = useI18n();
  const total = Object.values(rule.instanceCounts).reduce((a, b) => a + (b ?? 0), 0);
  const firing = rule.instanceCounts.firing ?? 0;
  const facts = [
    firing > 0 && total > 1
      ? rule.dataHidden
        ? t("alerting.list.instances", { count: firing })
        : t("alerting.rules.seriesFiring", { firing, total })
      : null,
    silencedUntil === null ? null : t("alerting.rules.silencedUntil", { at: end }),
    listSentence(t, language, rule),
    firesAt === null ? null : t("alerting.list.firesAt", { at: firesAt }),
  ].filter((part): part is string => part !== null);
  const problem =
    rule.lastError === null || rule.paused
      ? null
      : evalErrorText(t, rule.lastError, rule.dataHidden);
  return (
    <Row
      {...menuRow(rule.id, menuOpen)}
      interactive
      actions={
        <ToolbarMenu
          label={t("alerting.rules.menu.label", { name: rule.name })}
          icon="more"
          entries={entries(rule, record)}
        />
      }
    >
      <div className="rule-list__phone">
        <span className="rule-list__phone-state">
          {rule.paused ? (
            <StateLabel state="paused" />
          ) : rule.state === null ? (
            <span className="rule-list__sub">{t("alerting.rules.notEvaluated")}</span>
          ) : (
            <>
              <StateLabel state={rule.state} />
              {since === null ? null : (
                <span className="rule-list__sub">{t("alerting.rules.since", { since })}</span>
              )}
            </>
          )}
        </span>
        {/* In a span of its own, so the link stays a link in text (WCAG 2.5.8). */}
        <span className="rule-list__phone-title">
          <Link
            to="/alerting/rules/$ruleId"
            params={{ ruleId: rule.id }}
            className="rule-list__phone-name"
          >
            {rule.name}
          </Link>
        </span>
        <span className="rule-list__sub">{problem ?? facts.join(" · ")}</span>
      </div>
    </Row>
  );
});

/** The rule's state with the line under it: how many series fire, or until when it is silenced. */
function RuleState({
  rule,
  silencedUntil: until,
  silenceEnd: end,
  silenceEndFull: endFull,
}: Pick<RowTexts, "silencedUntil" | "silenceEnd" | "silenceEndFull"> & { rule: Rule }) {
  const { t } = useI18n();
  if (rule.paused) return <StateLabel state="paused" />;
  if (rule.state === null) {
    return <span className="rule-list__sub">{t("alerting.rules.notEvaluated")}</span>;
  }
  const total = Object.values(rule.instanceCounts).reduce((a, b) => a + (b ?? 0), 0);
  const firing = rule.instanceCounts.firing ?? 0;
  return (
    <span className="rule-list__lines">
      <StateLabel state={rule.state} />
      {firing > 0 && total > 1 ? (
        <span className="rule-list__sub">
          {rule.dataHidden
            ? t("alerting.list.instances", { count: firing })
            : t("alerting.rules.seriesFiring", { firing, total })}
        </span>
      ) : null}
      {until === null ? null : (
        <span className="rule-list__sub" title={t("alerting.rules.silencedUntil", { at: endFull })}>
          <time dateTime={new Date(until).toISOString()} aria-hidden="true">
            {t("alerting.rules.silencedUntil", { at: end })}
          </time>
          <span className="visually-hidden">
            {t("alerting.rules.silencedUntil", { at: endFull })}
          </span>
        </span>
      )}
    </span>
  );
}

/**
 * Where a rule notifies, the third line under its name: "→ Richtlinie „Vertrieb“ · Vertrieb
 * Bereitschaft", or "→ direkt · …" for a rule with its own contact points.
 */
function RouteLine({ rule, to }: { rule: Rule; to: string }) {
  const { t } = useI18n();
  if (rule.routing === "direct") {
    return (
      <CutText
        className="rule-list__sub"
        text={[t("alerting.list.direct"), ...(to === "" ? [] : [to])].join(" · ")}
      />
    );
  }
  const routes = rule.routes ?? [];
  const first = routes[0];
  if (first === undefined) return null;
  const policy = first.path[first.path.length - 1]?.name ?? "";
  const parts = [
    t("alerting.list.viaPolicy", { name: policy }),
    ...(routes.length > 1
      ? [
          routes.length === 2
            ? t("alerting.routing.moreOne")
            : t("alerting.routing.more", { count: routes.length - 1 }),
        ]
      : []),
    to === "" ? t("alerting.policies.notDeliveredShort") : to,
    // Without the source's data the way follows only the rule's own labels.
    ...(rule.dataHidden ? [t("alerting.routing.hiddenWayShort")] : []),
  ];
  return <CutText className="rule-list__sub" text={parts.join(" · ")} />;
}

/** The instances of an opened rule: state, labels, value, since when, and "Stummschalten". */
function Instances({
  orgId,
  rule,
  canWrite,
  language,
}: {
  orgId: string;
  rule: Rule;
  canWrite: boolean;
  language: string;
}) {
  const { t } = useI18n();
  const time = useAlertTime();
  const detail = useRuleDetail(orgId, rule, !rule.paused && rule.state !== null);
  if (rule.paused || rule.state === null) {
    return (
      <p className="rule-list__sub">
        {t(rule.paused ? "alerting.rules.noInstancesPaused" : "alerting.rules.noInstances")}
      </p>
    );
  }
  if (detail.data === undefined) {
    return detail.isPending ? (
      <Skeleton lines={2} />
    ) : (
      <p className="rule-list__sub">
        {`${t("alerting.list.instancesUnavailable")} ${alertingErrorText(t, detail.error)}`}
      </p>
    );
  }
  const hidden = detail.data.dataHidden;
  const instances = [...(detail.data.instances ?? [])].sort(
    (a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state),
  );
  if (instances.length === 0) {
    return <p className="rule-list__sub">{t("alerting.rules.noInstances")}</p>;
  }
  return (
    <ul
      className="rule-list__instances"
      aria-label={t("alerting.rules.instancesOf", { name: rule.name })}
    >
      {instances.map((instance) => (
        <li key={instance.fingerprint} className="rule-list__instance">
          <StateLabel
            state={
              instance.silencedBy.length > 0 && instance.state === "firing"
                ? "silenced"
                : instance.state
            }
          />
          {/* Always a cell, also without labels, so the columns stay in place. */}
          <span>
            {hidden ? (
              <span className="rule-list__sub">{t("alerting.dataHidden.labels")}</span>
            ) : (
              <LabelChips labels={instance.labels} />
            )}
          </span>
          <span className="rule-list__value">
            {instance.lastError !== null
              ? evalErrorText(t, instance.lastError, hidden)
              : hidden
                ? t("alerting.dataHidden.value")
                : instance.lastValue === null
                  ? "–"
                  : formatNumber(instance.lastValue, language)}
          </span>
          <span className="rule-list__sub">
            {t("alerting.rules.since", { since: time(instance.stateSince) })}
          </span>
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
  );
}

/** "Noch keine Datenquelle ist für Alerting freigegeben", with the way to the data sources. */
function NoSourceNote() {
  const { t } = useI18n();
  return (
    <Notice
      role="status"
      actions={
        <Link to="/data-sources" search={{}} className={buttonClass({ variant: "secondary" })}>
          {t("alerting.empty.toSources")}
        </Link>
      }
    >
      {t("alerting.list.noSource")}
    </Notice>
  );
}

/**
 * No rule yet (frame 17, A12): the three first steps with their state, each with its link, read
 * from what the page loads anyway (opted-in sources, contact points, rules). They go with the
 * first rule.
 */
function FirstSteps(props: RuleListProps) {
  const { t } = useI18n();
  const source = props.optedIn?.[0];
  const sourceDone = source !== undefined;
  const pointDone = props.points !== undefined && props.points.length > 0;
  const done = (sourceDone ? 1 : 0) + (pointDone ? 1 : 0);
  return (
    <Card title={t("alerting.empty.title")} titleAs="h2" padded className="rule-list__first">
      <p className="rule-list__lead">{t("alerting.list.firstText")}</p>
      <List label={t("alerting.list.firstSteps")}>
        <Step
          done={sourceDone}
          number={1}
          title={t("alerting.list.stepSource")}
          detail={
            source === undefined
              ? t("alerting.list.stepSourceText")
              : t("alerting.list.stepSourceDone", { name: source.name })
          }
          action={
            sourceDone ? null : (
              <Link
                to="/data-sources"
                search={{}}
                className={buttonClass({ variant: "secondary" })}
              >
                {t("alerting.empty.toSources")}
              </Link>
            )
          }
        />
        <Step
          done={pointDone}
          number={2}
          title={t("alerting.list.stepPoint")}
          detail={t("alerting.list.stepPointText")}
          action={
            pointDone || !props.canContacts ? null : (
              <Link to="/alerting/contact-points" className={buttonClass({ variant: "secondary" })}>
                {t("alerting.list.stepPointAction")}
              </Link>
            )
          }
        />
        <Step
          done={false}
          number={3}
          title={t("alerting.list.stepRule")}
          detail={t("alerting.list.stepRuleText")}
          action={
            props.canWrite ? (
              <Link
                to="/alerting/rules/new"
                search={{}}
                className={buttonClass({ variant: "secondary" })}
              >
                {t("alerting.rules.add")}
              </Link>
            ) : null
          }
        />
      </List>
      <p className="rule-list__sub">{t("alerting.list.stepsDone", { done })}</p>
    </Card>
  );
}

function Step({
  done,
  number,
  title,
  detail,
  action,
}: {
  done: boolean;
  number: number;
  title: string;
  detail: string;
  action: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Row
      title={title}
      detail={detail}
      leading={
        done ? (
          <span className="rule-list__step rule-list__step--done">
            <Icon name="check" />
            <span className="visually-hidden">{t("alerting.list.stepDone")}</span>
          </span>
        ) : (
          <span className="rule-list__step" aria-hidden="true">
            {number}
          </span>
        )
      }
      actions={action ?? undefined}
    />
  );
}
