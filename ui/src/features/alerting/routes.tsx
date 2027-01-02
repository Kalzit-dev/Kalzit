import { createRoute, lazyRouteComponent, redirect } from "@tanstack/react-router";
import { appRoute } from "../../app/baseRoutes";
import { datasourcesQuery } from "../datasources/api";
import {
  ALERT_STATES,
  type AlertState,
  CONTACT_KINDS,
  type ContactKind,
  contactPointsQuery,
  rulesQuery,
  silencesQuery,
} from "./api";

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

export interface RulesSearch {
  /** Only rules in this state; `paused` for the paused ones. */
  state?: AlertState | "paused" | undefined;
  /** Only the rules on this data source ("Regeln ansehen" at a source). */
  source?: string | undefined;
}

export interface NewRuleSearch {
  /** "Alert-Regel erstellen" from a panel: its query, variables and range are copied. */
  dashboard?: string | undefined;
  panel?: string | undefined;
  /** "Duplizieren": the rule the new one starts from. */
  from?: string | undefined;
}

export interface SilencesSearch {
  /** Opens the dialog with conditions from an instance: the rule and these labels. */
  rule?: string | undefined;
  fingerprint?: string | undefined;
  /** Opens an empty dialog. */
  create?: boolean | undefined;
  /** Opens the dialog with these `name=value` matchers (a routed group's "Stummschalten"). */
  label?: string[] | undefined;
  expired?: boolean | undefined;
}

export interface NewContactPointSearch {
  /** Chooses the kind beforehand (route table 19). */
  kind?: ContactKind | undefined;
}

export interface PoliciesSearch {
  /** Fills "Weg prüfen" with this rule (board Redesign089, frame 16; the rule's "Wohin es geht"). */
  check?: string | undefined;
}

export interface NewPolicySearch {
  /** The policy the new one goes under; the root when left out. */
  parent?: string | undefined;
  /** "Duplizieren": the policy the new one starts from. */
  from?: string | undefined;
  /** "Eigene Richtlinie für diese Regel": a policy on `alertname` with "weiter prüfen". */
  alertname?: string | undefined;
}

export interface HistorySearch {
  rule?: string | undefined;
  /** Only state changes or only deliveries. */
  kind?: "transition" | "delivery" | undefined;
  state?: AlertState | undefined;
  label?: string | undefined;
  /** Hours back from now. */
  hours?: number | undefined;
}

/** `label` once or repeated in the address; only `name=value` pairs with a name count. */
export function labelList(value: unknown): string[] | undefined {
  const all = Array.isArray(value) ? value : [value];
  const pairs = all.filter(
    (item): item is string => typeof item === "string" && item.indexOf("=") > 0,
  );
  return pairs.length === 0 ? undefined : pairs;
}

const isState = (value: unknown): value is AlertState =>
  typeof value === "string" && (ALERT_STATES as readonly string[]).includes(value);

const rulesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting",
  validateSearch: (search: Record<string, unknown>): RulesSearch => ({
    state: search.state === "paused" ? "paused" : isState(search.state) ? search.state : undefined,
    source: text(search.source),
  }),
  staticData: {
    prime: (ask, { orgId, permissions }) => {
      if (!permissions.has("alerts:read")) return;
      ask(rulesQuery(orgId));
      ask(datasourcesQuery(orgId));
      ask(contactPointsQuery(orgId));
      ask(silencesQuery(orgId, "active"));
    },
  },
  component: lazyRouteComponent(() => import("./RulesPage"), "RulesPage"),
});

const newRuleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/rules/new",
  validateSearch: (search: Record<string, unknown>): NewRuleSearch => ({
    dashboard: text(search.dashboard),
    panel: text(search.panel),
    from: text(search.from),
  }),
  component: lazyRouteComponent(() => import("./RuleEditorPage"), "NewRulePage"),
});

export type RuleHistorySearch = Omit<HistorySearch, "rule">;

function historySearch(search: Record<string, unknown>): HistorySearch {
  const hours = Number(search.hours);
  return {
    rule: text(search.rule),
    kind: search.kind === "transition" || search.kind === "delivery" ? search.kind : undefined,
    state: isState(search.state) ? search.state : undefined,
    label: text(search.label),
    hours: Number.isInteger(hours) && hours > 0 && hours <= 24 * 90 ? hours : undefined,
  };
}

// The screens of one rule (board Redesign089, frame 11 and route table 19, D9): a rule's address
// shows its overview, the editor is under `/edit` and the rule's history is a tab of its own.
const editRuleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/rules/$ruleId",
  component: lazyRouteComponent(() => import("./RuleOverviewPage"), "RuleOverviewPage"),
});

const ruleEditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/rules/$ruleId/edit",
  component: lazyRouteComponent(() => import("./RuleEditorPage"), "EditRulePage"),
});

const ruleHistoryRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/rules/$ruleId/history",
  validateSearch: (search: Record<string, unknown>): RuleHistorySearch => {
    const { rule: _rule, ...rest } = historySearch(search);
    return rest;
  },
  component: lazyRouteComponent(() => import("./RuleOverviewPage"), "RuleHistoryPage"),
});

const contactPointsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/contact-points",
  component: lazyRouteComponent(() => import("./ContactPointsPage"), "ContactPointsPage"),
});

// A contact point's own page (board Redesign089, frame 15, D13, route table 19).
const contactPointNewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/contact-points/new",
  validateSearch: (search: Record<string, unknown>): NewContactPointSearch => ({
    kind: CONTACT_KINDS.find((kind) => kind === search.kind),
  }),
  component: lazyRouteComponent(() => import("./ContactPointEditorPage"), "NewContactPointPage"),
});

const contactPointRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/contact-points/$contactPointId",
  component: lazyRouteComponent(() => import("./ContactPointEditorPage"), "ContactPointPage"),
});

const policiesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/policies",
  validateSearch: (search: Record<string, unknown>): PoliciesSearch => ({
    check: text(search.check),
  }),
  component: lazyRouteComponent(() => import("./PoliciesPage"), "PoliciesPage"),
});

const newPolicyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/policies/new",
  validateSearch: (search: Record<string, unknown>): NewPolicySearch => ({
    parent: text(search.parent),
    from: text(search.from),
    alertname: text(search.alertname),
  }),
  component: lazyRouteComponent(() => import("./PolicyEditorPage"), "NewPolicyPage"),
});

const editPolicyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/policies/$policyId",
  component: lazyRouteComponent(() => import("./PolicyEditorPage"), "EditPolicyPage"),
});

const silencesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/silences",
  validateSearch: (search: Record<string, unknown>): SilencesSearch => ({
    rule: text(search.rule),
    fingerprint: text(search.fingerprint),
    create: search.create === true || search.create === "true" ? true : undefined,
    label: labelList(search.label),
    expired: search.expired === true || search.expired === "true" ? true : undefined,
  }),
  component: lazyRouteComponent(() => import("./SilencesPage"), "SilencesPage"),
});

/** Where "Stummschalten" in a notification leads: the dialog for the rule (`?ruleId=`, a rule's
 * message) or with the group's labels as matchers (`?label=k=v&label=...`, a routed group's
 * message), else an empty dialog. */
export function newSilenceTarget(search: {
  ruleId?: string | undefined;
  label?: string[] | undefined;
}): SilencesSearch {
  if (search.ruleId !== undefined) return { rule: search.ruleId };
  if (search.label !== undefined) return { label: search.label };
  return { create: true };
}

const newSilenceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/silences/new",
  validateSearch: (
    search: Record<string, unknown>,
  ): { ruleId?: string | undefined; label?: string[] | undefined } => ({
    ruleId: text(search.ruleId),
    label: labelList(search.label),
  }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/alerting/silences", search: newSilenceTarget(search), replace: true });
  },
});

const historyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/history",
  validateSearch: historySearch,
  // One rule's history is the rule's own tab (route table 19).
  beforeLoad: ({ search }) => {
    if (search.rule !== undefined) {
      const { rule, ...rest } = search;
      throw redirect({
        to: "/alerting/rules/$ruleId/history",
        params: { ruleId: rule },
        search: rest,
        replace: true,
      });
    }
  },
  component: lazyRouteComponent(() => import("./HistoryPage"), "HistoryPage"),
});

export const alertingRoutes = [
  rulesRoute,
  newRuleRoute,
  editRuleRoute,
  ruleEditRoute,
  ruleHistoryRoute,
  contactPointsRoute,
  contactPointNewRoute,
  contactPointRoute,
  policiesRoute,
  newPolicyRoute,
  editPolicyRoute,
  silencesRoute,
  newSilenceRoute,
  historyRoute,
] as const;
