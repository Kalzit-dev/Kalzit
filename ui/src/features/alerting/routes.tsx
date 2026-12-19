import { createRoute, lazyRouteComponent, redirect } from "@tanstack/react-router";
import { appRoute } from "../../app/baseRoutes";
import { switchOn } from "../../lib/switches";
import { ALERT_STATES, type AlertState, CONTACT_KINDS, type ContactKind } from "./api";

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

const isState = (value: unknown): value is AlertState =>
  typeof value === "string" && (ALERT_STATES as readonly string[]).includes(value);

const rulesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting",
  validateSearch: (search: Record<string, unknown>): RulesSearch => ({
    state: search.state === "paused" ? "paused" : isState(search.state) ? search.state : undefined,
    source: text(search.source),
  }),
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

// The screens of one rule (board Redesign089, frame 11 and route table 19, D9). With the alerting
// switch on, a rule's address shows its overview, the editor moves to `/edit` and the rule's
// history is a tab of its own; with it off, the address shows the editor as before and the two
// new addresses lead to it and to the organization's history. Read at each render, so a test or
// the development tools may change the switch without a new module.
const RuleOverview = lazyRouteComponent(() => import("./RuleOverviewPage"), "RuleOverviewPage");
const RuleHistory = lazyRouteComponent(() => import("./RuleOverviewPage"), "RuleHistoryPage");
const RuleEditor = lazyRouteComponent(() => import("./RuleEditorPage"), "EditRulePage");

function RulePage() {
  return switchOn("alerting") ? <RuleOverview /> : <RuleEditor />;
}
// The router loads a route's code before it draws it; this loads the screen the switch picks.
RulePage.preload = () => (switchOn("alerting") ? RuleOverview : RuleEditor).preload?.();

const editRuleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/rules/$ruleId",
  component: RulePage,
});

const ruleEditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/rules/$ruleId/edit",
  beforeLoad: ({ params }) => {
    if (!switchOn("alerting")) {
      throw redirect({ to: "/alerting/rules/$ruleId", params, replace: true });
    }
  },
  component: RuleEditor,
});

const ruleHistoryRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/rules/$ruleId/history",
  validateSearch: (search: Record<string, unknown>): RuleHistorySearch => {
    const { rule: _rule, ...rest } = historySearch(search);
    return rest;
  },
  beforeLoad: ({ params, search }) => {
    if (!switchOn("alerting")) {
      throw redirect({
        to: "/alerting/history",
        search: { ...search, rule: params.ruleId },
        replace: true,
      });
    }
  },
  component: RuleHistory,
});

const contactPointsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/contact-points",
  component: lazyRouteComponent(() => import("./ContactPointsPage"), "ContactPointsPage"),
});

// A contact point's own page (board Redesign089, frame 15, D13, route table 19), behind the
// alerting switch; with it off both addresses lead to the list and its dialog, as before.
const contactPointNewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/contact-points/new",
  validateSearch: (search: Record<string, unknown>): NewContactPointSearch => ({
    kind: CONTACT_KINDS.find((kind) => kind === search.kind),
  }),
  beforeLoad: () => {
    if (!switchOn("alerting")) {
      throw redirect({ to: "/alerting/contact-points", replace: true });
    }
  },
  component: lazyRouteComponent(() => import("./ContactPointEditorPage"), "NewContactPointPage"),
});

const contactPointRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/contact-points/$contactPointId",
  beforeLoad: () => {
    if (!switchOn("alerting")) {
      throw redirect({ to: "/alerting/contact-points", replace: true });
    }
  },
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
    expired: search.expired === true || search.expired === "true" ? true : undefined,
  }),
  component: lazyRouteComponent(() => import("./SilencesPage"), "SilencesPage"),
});

/** "Stummschalten" in a notification (`/alerting/silences/new?ruleId=`): the dialog for the rule. */
const newSilenceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/silences/new",
  validateSearch: (search: Record<string, unknown>): { ruleId?: string | undefined } => ({
    ruleId: text(search.ruleId),
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/alerting/silences",
      search: search.ruleId === undefined ? { create: true } : { rule: search.ruleId },
      replace: true,
    });
  },
});

const historyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/alerting/history",
  validateSearch: historySearch,
  // One rule's history is the rule's own tab with the switch on (route table 19).
  beforeLoad: ({ search }) => {
    if (switchOn("alerting") && search.rule !== undefined) {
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
