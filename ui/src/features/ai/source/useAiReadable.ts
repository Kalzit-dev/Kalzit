import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { aiAdminKeys, fetchAiReadableSources } from "../adminApi";
import { useAiStatusFor } from "../useAiStatus";

/** The list of data sources open to AI, for a caller who has to know whether it is there. */
export function useAiReadableList(orgId: string | undefined): UseQueryResult<string[]> {
  const { usable } = useAiStatusFor(orgId);
  return useQuery({
    queryKey: aiAdminKeys.readable(orgId ?? ""),
    queryFn: ({ signal }) => fetchAiReadableSources(orgId ?? "", signal),
    enabled: usable && orgId !== undefined,
  });
}

/**
 * The data sources open to AI in an organization, for the "AI may read" badge of the list.
 * Asked only while AI is usable there; otherwise empty, so nothing of AI shows.
 */
export function useAiReadableSources(orgId: string | undefined): ReadonlySet<string> {
  const { usable } = useAiStatusFor(orgId);
  const query = useAiReadableList(orgId);
  return new Set(usable ? (query.data ?? []) : []);
}
