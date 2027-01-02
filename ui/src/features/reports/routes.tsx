import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import { appRoute } from "../../app/baseRoutes";
import { reportsQuery } from "./api";

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

export const REPORT_FILTERS = ["mine", "problems"] as const;
export type ReportFilter = (typeof REPORT_FILTERS)[number];

export interface ReportsSearch {
  filter?: ReportFilter | undefined;
  /** Only the reports of this dashboard ("Berichte zu diesem Dashboard"). */
  dashboard?: string | undefined;
}

export interface NewReportSearch {
  /** "Bericht anlegen" on a dashboard: it, with the range and values chosen there. */
  dashboard?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  vars?: Record<string, string> | undefined;
  /** "Duplizieren": the report the new one starts from. */
  copy?: string | undefined;
}

export const RUN_FILTERS = ["problems"] as const;

export interface RunsSearch {
  /** The run whose row is open ("Lauf ansehen" from the list, a notice or the failure mail). */
  run?: string | undefined;
  /** Only runs that failed, were cut short or left someone out. */
  filter?: (typeof RUN_FILTERS)[number] | undefined;
}

function variables(value: unknown): Record<string, string> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value).flatMap(([name, item]): [string, string][] =>
    typeof item === "string" ? [[name, item]] : [],
  );
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

const reportsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/reports",
  validateSearch: (search: Record<string, unknown>): ReportsSearch => ({
    filter: REPORT_FILTERS.find((filter) => filter === search.filter),
    dashboard: text(search.dashboard),
  }),
  staticData: {
    prime: (ask, { orgId, permissions }) => {
      if (permissions.has("reports:read")) ask(reportsQuery(orgId));
    },
  },
  component: lazyRouteComponent(() => import("./ReportsPage"), "ReportsPage"),
});

const newReportRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/reports/new",
  validateSearch: (search: Record<string, unknown>): NewReportSearch => ({
    dashboard: text(search.dashboard),
    from: text(search.from),
    to: text(search.to),
    vars: variables(search.vars),
    copy: text(search.copy),
  }),
  component: lazyRouteComponent(() => import("./ReportEditorPage"), "NewReportPage"),
});

const editReportRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/reports/$reportId",
  component: lazyRouteComponent(() => import("./ReportEditorPage"), "EditReportPage"),
});

const runsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/reports/$reportId/runs",
  validateSearch: (search: Record<string, unknown>): RunsSearch => ({
    run: text(search.run),
    filter: RUN_FILTERS.find((filter) => filter === search.filter),
  }),
  component: lazyRouteComponent(() => import("./ReportRunsPage"), "ReportRunsPage"),
});

// The preview as a page of its own (board Redesign089, frame 6, D4). Behind the reports switch;
// without it the address leads to the report's settings.
const previewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/reports/$reportId/preview",
  component: lazyRouteComponent(() => import("./ReportPreviewPage"), "ReportPreviewPage"),
});

const newPreviewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/reports/new/preview",
  component: lazyRouteComponent(() => import("./ReportPreviewPage"), "NewReportPreviewPage"),
});

export const reportsRoutes = [
  reportsRoute,
  newReportRoute,
  newPreviewRoute,
  editReportRoute,
  previewRoute,
  runsRoute,
] as const;
