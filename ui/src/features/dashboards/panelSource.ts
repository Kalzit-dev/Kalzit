import { useQuery } from "@tanstack/react-query";
import { awaitsFirstAnswer } from "../../lib/firstAnswer";
import { type LoadFailure, loadFailure } from "../../lib/loadFailure";
import { DASHBOARDS_KEY, dashboardQuery, fetchDashboards } from "./api";
import { type DashboardModel, type PanelModel, readingOrder } from "./model";

/** Every dashboard the person can read, for a picker: an organization has a few hundred. */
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

/** What `PanelPicker` chooses from, and what a page needs of the chosen dashboard itself. */
export interface PanelSource {
  /** The dashboards the person can read, by title; empty until they are here. */
  dashboards: readonly { id: string; title: string }[];
  dashboardsFailure: LoadFailure | null;
  /** The chosen dashboard; undefined while none is chosen or it is on its way. */
  model: DashboardModel | undefined;
  dashboardFailure: LoadFailure | null;
  /** The chosen dashboard's panels in reading order. */
  panels: readonly PanelModel[];
  /** The chosen dashboard's name, from whichever answer came first; undefined until then. */
  title: string | undefined;
  /** An answer that may name the chosen dashboard is still on its way for the first time. */
  waiting: boolean;
  /** The chosen dashboard itself is still on its way for the first time. */
  modelWaiting: boolean;
}

/** Reads the dashboards to choose from and, once `dashboardId` is not empty, that dashboard. */
export function usePanelSource(orgId: string, dashboardId: string): PanelSource {
  const chosen = dashboardId !== "";
  const dashboards = useQuery({
    queryKey: [DASHBOARDS_KEY, orgId, "names"],
    queryFn: ({ signal }) => allDashboards(orgId, signal),
    enabled: orgId !== "",
    staleTime: 60_000,
  });
  const dashboard = useQuery({
    ...dashboardQuery(orgId, dashboardId),
    enabled: orgId !== "" && chosen,
  });
  const model = dashboard.data?.model;
  return {
    dashboards: dashboards.data ?? [],
    dashboardsFailure: loadFailure(dashboards),
    model,
    dashboardFailure: chosen ? loadFailure(dashboard) : null,
    panels: model === undefined ? [] : readingOrder(model.panels),
    title: model?.title ?? dashboards.data?.find((item) => item.id === dashboardId)?.title,
    waiting: chosen && [dashboards, dashboard].some(awaitsFirstAnswer),
    modelWaiting: chosen && awaitsFirstAnswer(dashboard),
  };
}
