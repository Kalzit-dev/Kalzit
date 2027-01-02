import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import type { ErrorBody } from "../../api/generated/shapes";
import { liveClient } from "../../live/client";
import { errorReason } from "../datasources/reasons";
import { refreshAll, refreshThread, summaryQuery } from "./cache";
import type { CommentsHub } from "./hub";
import { useLost } from "./useLost";

/** The first wait before following is asked for again, doubled up to the last. */
export const FOLLOW_AGAIN_MS = 30_000;
export const FOLLOW_AGAIN_MAX_MS = 300_000;

/** Ends of following that waiting does not change. */
const FINAL = new Set(["comments.off", "live.unauthenticated"]);

export interface CommentsSyncProps {
  orgId: string;
  dashboardId: string;
  /** In the trash nobody follows; back from there, following starts again. */
  trashed: boolean;
  hub: CommentsHub;
}

/**
 * Keeps the comments of the open dashboard current and draws nothing: it reads the counts and
 * what the reader may do, and hears over the live connection when a thread changed. It is mounted
 * only where comments are on, above the dashboard's versions, so a save never ends it.
 */
export default function CommentsSync({ orgId, dashboardId, trashed, hub }: CommentsSyncProps) {
  const client = useQueryClient();
  const scope = { orgId, dashboardId };
  const summary = useQuery(summaryQuery(scope));
  const { data, error } = summary;
  useLost(scope, hub, error);
  useEffect(() => {
    if (data !== undefined) {
      const { counts, ...access } = data;
      hub.set({ counts, access, off: false });
    }
  }, [data, hub]);
  useEffect(() => {
    if (errorReason(error)?.reason === "comments.off") {
      hub.close();
      hub.set({ off: true });
    }
  }, [error, hub]);

  // Every try to follow is a new number; `failed` counts those that ended, for the wait.
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(0);
  const [wait, setWait] = useState<number | null>(null);

  const onThread = useEffectEvent((threadId: string | undefined) => {
    setFailed(0);
    void (threadId === undefined
      ? refreshAll(client, scope)
      : refreshThread(client, scope, threadId));
  });
  const onEnd = useEffectEvent((body: ErrorBody) => {
    const reason = body.reason ?? "";
    if (FINAL.has(reason)) {
      // The summary says by itself that comments are off, and for whom.
      if (reason === "comments.off") void refreshAll(client, scope);
      return;
    }
    if (reason === "live.joins_too_fast") {
      setWait(Math.max(1, Number(body.params?.seconds) || 1) * 1000);
      return;
    }
    // Rights lost or the dashboard in the trash: what is shown may no longer be true.
    void refreshAll(client, scope);
    setWait(Math.min(FOLLOW_AGAIN_MAX_MS, FOLLOW_AGAIN_MS * 2 ** failed));
    setFailed(failed + 1);
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt asks again
  useEffect(() => {
    if (trashed) return;
    const following = liveClient(orgId).attach(() => ({ type: "comments", dashboardId }), {
      onMessage: (message) => {
        if (message.type === "comments") onThread(message.threadId);
      },
      onError: (body) => onEnd(body),
    });
    return () => following.end();
  }, [orgId, dashboardId, trashed, attempt]);

  useEffect(() => {
    if (wait === null) return;
    const timer = window.setTimeout(() => {
      setWait(null);
      setAttempt((n) => n + 1);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [wait]);

  return null;
}
