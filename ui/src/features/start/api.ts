import { queryOptions } from "@tanstack/react-query";
import { expectShape, isRecord, request } from "../../api/client";
import type { StartPage } from "../../api/generated/shapes";

/** A person's Start page: their own views, or the default they follow (docs/api/start.md). */

const START_KEY = "start";

const isStartPage = (value: unknown): value is StartPage =>
  isRecord(value) &&
  Array.isArray(value.blockTypes) &&
  Array.isArray(value.views) &&
  value.views.length > 0 &&
  value.views.every(
    (view) => isRecord(view) && isRecord(view.doc) && Array.isArray(view.doc.blocks),
  );

export async function fetchStart(orgId: string, signal?: AbortSignal): Promise<StartPage> {
  const path = `/api/orgs/${encodeURIComponent(orgId)}/start`;
  return expectShape(await request("GET", path, undefined, { signal }), isStartPage, "start");
}

export function startQuery(orgId: string) {
  return queryOptions({
    queryKey: [START_KEY, orgId],
    queryFn: ({ signal }) => fetchStart(orgId, signal),
  });
}
