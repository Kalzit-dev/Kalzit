import { queryOptions } from "@tanstack/react-query";
import { expectShape, isRecord, request } from "../../api/client";
import type { StartPage, StartView } from "../../api/generated/shapes";
import type { SentDocument } from "./edit/draft";

/** A person's Start page: their own views, or the default they follow (docs/api/start.md). */

export const START_KEY = "start";

export const isStartView = (view: unknown): view is StartView =>
  isRecord(view) && isRecord(view.doc) && Array.isArray(view.doc.blocks);

const isStartPage = (value: unknown): value is StartPage =>
  isRecord(value) &&
  Array.isArray(value.blockTypes) &&
  Array.isArray(value.views) &&
  value.views.length > 0 &&
  value.views.every(isStartView);

const startPath = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}/start`;

const viewPath = (orgId: string, viewId: string) =>
  `${startPath(orgId)}/views/${encodeURIComponent(viewId)}`;

export async function fetchStart(orgId: string, signal?: AbortSignal): Promise<StartPage> {
  const answer = await request("GET", startPath(orgId), undefined, { signal });
  return expectShape(answer, isStartPage, "start");
}

/** A view of the person's own, made from the default in effect and what they changed in it. */
export async function createView(
  orgId: string,
  input: { name: string; from: "default"; doc: SentDocument },
): Promise<StartView> {
  const answer = await request("POST", `${startPath(orgId)}/views`, input);
  return expectShape(answer, isStartView, "start view");
}

/** `version` is the one the changes are based on; another stored one is a `version_conflict`. */
export async function saveView(
  orgId: string,
  viewId: string,
  input: { version: number; name: string; doc: SentDocument },
): Promise<StartView> {
  const answer = await request("PUT", viewPath(orgId, viewId), input);
  return expectShape(answer, isStartView, "start view");
}

/** The view becomes the default in effect; the only one goes, and the person follows it again. */
export async function resetView(orgId: string, viewId: string): Promise<StartPage> {
  const answer = await request("POST", `${viewPath(orgId, viewId)}/reset`);
  return expectShape(answer, isStartPage, "start");
}

export function startQuery(orgId: string) {
  return queryOptions({
    queryKey: [START_KEY, orgId],
    queryFn: ({ signal }) => fetchStart(orgId, signal),
  });
}
