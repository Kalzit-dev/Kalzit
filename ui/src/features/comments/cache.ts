import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import {
  COMMENTS_KEY,
  type CommentList,
  type CommentThread,
  fetchThread,
  fetchThreads,
  type ThreadAnswer,
  type ThreadFilter,
} from "./api";

/** The dashboard whose comments are read. */
export interface CommentsScope {
  orgId: string;
  dashboardId: string;
}

/** Threads per page of the drawer. */
const PAGE = 30;

const all = (scope: CommentsScope) => [COMMENTS_KEY, scope.orgId, scope.dashboardId];
const lists = (scope: CommentsScope) => [...all(scope), "list"];

/** The counts and what the reader may do; no more threads than the route asks for. */
export function summaryQuery(scope: CommentsScope) {
  return {
    queryKey: [...all(scope), "summary"],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const filter = { state: "open", panelId: null, limit: 1 } as const;
      const {
        items: _,
        nextCursor: __,
        ...summary
      } = await fetchThreads(scope.orgId, scope.dashboardId, filter, signal);
      return summary;
    },
  };
}

export function listQuery(scope: CommentsScope, filter: ThreadFilter) {
  return {
    queryKey: [...lists(scope), filter],
    queryFn: ({ signal, pageParam }: { signal: AbortSignal; pageParam: string | null }) =>
      fetchThreads(
        scope.orgId,
        scope.dashboardId,
        { ...filter, limit: PAGE, cursor: pageParam },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page: CommentList) => page.nextCursor,
  };
}

/** One thread by itself: the one a link names. */
export function threadQuery(scope: CommentsScope, threadId: string) {
  return {
    queryKey: [...all(scope), "thread", threadId],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchThread(scope.orgId, scope.dashboardId, threadId, signal),
  };
}

const openedAt = (thread: CommentThread) => thread.comments[0]?.createdAt ?? 0;

/** The pages with the thread as it is now: replaced, taken out, or put in its place by time. */
export function placeThread(
  data: InfiniteData<CommentList, string | null>,
  filter: ThreadFilter,
  threadId: string,
  thread: CommentThread | null,
): InfiniteData<CommentList, string | null> {
  const fits =
    thread !== null &&
    (thread.resolvedAt !== null) === (filter.state === "resolved") &&
    (filter.panelId === null || filter.panelId === thread.panelId);
  let placed = !fits;
  const pages = data.pages.map((page) => {
    const items = page.items.flatMap((item) => {
      if (item.id !== threadId) return [item];
      if (!fits || placed) return [];
      placed = true;
      return [thread];
    });
    return { ...page, items };
  });
  if (!placed && thread !== null) {
    const at = openedAt(thread);
    for (const [n, page] of pages.entries()) {
      const before = page.items.findIndex((item) => openedAt(item) < at);
      // Older than all that is loaded: it comes with its own page, unless this is the last one.
      if (before !== -1 || page.nextCursor === null) {
        const place = before === -1 ? page.items.length : before;
        pages[n] = { ...page, items: page.items.toSpliced(place, 0, thread) };
        break;
      }
    }
  }
  return { ...data, pages };
}

/** Takes the server's answer about one thread into everything that shows it. */
export function applyAnswer(
  client: QueryClient,
  scope: CommentsScope,
  threadId: string,
  answer: ThreadAnswer,
): void {
  client.setQueryData(threadQuery(scope, threadId).queryKey, answer);
  client.setQueryData(
    summaryQuery(scope).queryKey,
    (old: Omit<CommentList, "items" | "nextCursor"> | undefined) =>
      old === undefined ? old : { ...old, counts: answer.counts },
  );
  for (const query of client.getQueryCache().findAll({ queryKey: lists(scope) })) {
    const filter = query.queryKey.at(-1) as ThreadFilter;
    client.setQueryData(
      query.queryKey,
      (old: InfiniteData<CommentList, string | null> | undefined) =>
        old === undefined ? old : placeThread(old, filter, threadId, answer.thread),
    );
  }
}

/** Reads one thread again after the server said it changed. */
export async function refreshThread(
  client: QueryClient,
  scope: CommentsScope,
  threadId: string,
): Promise<void> {
  try {
    applyAnswer(
      client,
      scope,
      threadId,
      await fetchThread(scope.orgId, scope.dashboardId, threadId),
    );
  } catch {
    // Gone, or no answer: the lists say which.
    await refreshAll(client, scope);
  }
}

/** Drops what was read; what is on screen asks again and shows why it gets nothing. */
export function forgetAll(client: QueryClient, scope: CommentsScope): Promise<void> {
  return client.resetQueries({
    queryKey: all(scope),
    // One that holds nothing was refused already: asking again would go round in circles.
    predicate: (query) => query.state.data !== undefined,
  });
}

export function refreshAll(client: QueryClient, scope: CommentsScope): Promise<void> {
  return client.invalidateQueries({ queryKey: all(scope) });
}
