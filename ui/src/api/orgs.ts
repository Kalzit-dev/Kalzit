import { queryOptions } from "@tanstack/react-query";
import { expectShape, isRecord, request } from "./client";

/** `GET /api/orgs/{orgId}`: the organization as the signed-in member sees it. */
export interface OrgDetails {
  id: string;
  name: string;
  /** A built-in role (owner, admin, editor, viewer) or the name of a custom role. */
  role: string;
  /** Effective permissions in this organization, such as `users:read` (docs/ARCHITECTURE.md). */
  permissions: string[];
  /** What of working together is on here; absent from a server that does not have it. */
  together?: Together | undefined;
}

/** The server's switch and the organization's own together, per part (docs/api/access.md). */
export interface Together {
  /** Profile pictures (docs/api/profiles.md). */
  pictures: boolean;
  /** Who has a dashboard open (docs/api/live.md, "Presence"). */
  presence: boolean;
  /** Comments on dashboards (docs/api/comments.md). */
  comments: boolean;
}

function isTogether(value: unknown): value is Together {
  return (
    isRecord(value) &&
    typeof value.pictures === "boolean" &&
    typeof value.presence === "boolean" &&
    typeof value.comments === "boolean"
  );
}

export function isOrgDetails(value: unknown): value is OrgDetails {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.role === "string" &&
    Array.isArray(value.permissions) &&
    value.permissions.every((permission) => typeof permission === "string") &&
    (value.together === undefined || isTogether(value.together))
  );
}

export async function fetchOrg(orgId: string, signal?: AbortSignal): Promise<OrgDetails> {
  const path = `/api/orgs/${encodeURIComponent(orgId)}`;
  return expectShape(
    await request("GET", path, undefined, { signal }),
    isOrgDetails,
    "organization",
  );
}

export const ORG_QUERY_KEY = "org";

export function orgQuery(orgId: string) {
  return queryOptions({
    queryKey: [ORG_QUERY_KEY, orgId],
    queryFn: ({ signal }) => fetchOrg(orgId, signal),
    staleTime: 60_000,
  });
}
