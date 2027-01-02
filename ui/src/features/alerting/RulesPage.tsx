import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import type { Provisioned } from "../../api/generated/shapes";
import { buttonClass } from "../../components/Button";
import { useRowContextMenu } from "../../components/ContextMenu";
import { ConfirmDialog } from "../../components/Dialog";
import { Icon } from "../../components/Icon";
import { Notice } from "../../components/Notice";
import { PageActions } from "../../components/Page";
import type { ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { showToast } from "../../lib/toasts";
import { datasourcesQuery } from "../datasources/api";
import { isLocked, useManagedOf } from "../provisioning/Managed";
import {
  ALERTING_KEY,
  type AlertState,
  alertingSourcesQuery,
  contactPointsQuery,
  deleteRule,
  type Rule,
  rulesQuery,
  setRulePaused,
  silencesQuery,
} from "./api";
import { RuleList } from "./RuleList";
import { alertingErrorText } from "./reasons";
import type { RulesSearch } from "./routes";
import { labelPairs, STATE_ORDER, sortRules } from "./ruleModel";
import { AlertingLayout, stateKey, useAlerting } from "./shared";

type Filter = AlertState | "paused" | "all";
const FILTERS: readonly Filter[] = ["all", ...STATE_ORDER, "paused"];

function matchesFilter(rule: Rule, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "paused") return rule.paused;
  return !rule.paused && rule.state === filter;
}

/**
 * "Alerting > Regeln" (board Redesign089, frame 10): the rules of the organization, sorted by state
 * and name, each as a sentence with where it notifies; a row opens to its instances. Filters by
 * state and text; the row menu holds the actions, "Stummschalten" moves to the instances.
 */
export function RulesPage() {
  const { t } = useI18n();
  const search = useSearch({ from: "/_app/alerting" }) as RulesSearch;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgId, permissions, status, canWrite, canContacts } = useAlerting();
  // Rules a provisioning set manages: marked in the list, changed through their files.
  const managed = useManagedOf("alertRule");
  const readable = permissions.has("alerts:read");
  const rules = useQuery({ ...rulesQuery(orgId), enabled: readable && orgId !== "" });
  const sources = useQuery({ ...datasourcesQuery(orgId), enabled: orgId !== "" });
  const optedIn = useQuery({ ...alertingSourcesQuery(orgId), enabled: readable && orgId !== "" });
  const points = useQuery({ ...contactPointsQuery(orgId), enabled: readable && orgId !== "" });
  const [text, setText] = useState("");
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
        (needle === "" ||
          rule.name.toLowerCase().includes(needle) ||
          labelPairs(rule.labels).some((pair) => pair.toLowerCase().includes(needle))),
    ),
  );
  const count = (f: Filter) => all.filter((rule) => matchesFilter(rule, f)).length;
  const ruleEntries = useRuleMenuEntries();
  const { mutate: setPaused } = pause;
  const entriesOf = (rule: Rule, record: Provisioned | undefined) =>
    ruleEntries(rule, {
      canWrite,
      locked: isLocked(record),
      onPause: (paused) => setPaused({ rule, paused }),
      onDelete: () => setDeleting(rule),
    });
  // A rule's "…" on a right click, a long press or the menu key (board ContextMenus086, frame 6).
  const rowMenu = useRowContextMenu((id) => {
    const rule = shown.find((each) => each.id === id);
    return rule === undefined
      ? null
      : { title: rule.name, entries: entriesOf(rule, managed.get(rule.id)) };
  });
  // Changes of state between two refreshes, said once per refresh (board frame 14).
  const live = (
    <p className="visually-hidden" role="status" aria-live="polite">
      {announcement}
    </p>
  );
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
          error: rules.data === undefined ? rules.error : null,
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
        entries={entriesOf}
        rowMenu={rowMenu}
      />
      {deleteDialog}
    </AlertingLayout>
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
    // A rule opens to its overview; the editor and its history have their own addresses (board
    // Redesign089, D9).
    const edit = () =>
      void navigate({ to: "/alerting/rules/$ruleId/edit", params: { ruleId: rule.id } });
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
        void navigate({ to: "/alerting/rules/$ruleId/history", params: { ruleId: rule.id } }),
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
