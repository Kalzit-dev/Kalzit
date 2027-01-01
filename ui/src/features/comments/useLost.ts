import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { isApiError } from "../../api/client";
import { type CommentsScope, forgetAll } from "./cache";
import type { CommentsHub } from "./hub";

/**
 * The dashboard may no longer be read, or is gone: what was read of its comments goes from the
 * screen and from memory, where a failed read alone would leave it. What the person typed stays.
 */
export function useLost(scope: CommentsScope, hub: CommentsHub, error: unknown): void {
  const client = useQueryClient();
  const { orgId, dashboardId } = scope;
  const lost = isApiError(error) && (error.status === 403 || error.status === 404);
  useEffect(() => {
    if (!lost) return;
    hub.set({ counts: null, access: null, selected: null, place: null });
    void forgetAll(client, { orgId, dashboardId });
  }, [lost, client, hub, orgId, dashboardId]);
}
