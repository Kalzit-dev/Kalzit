import {
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  useInfiniteQuery,
} from "@tanstack/react-query";
import { awaitsFirstAnswer } from "../../../lib/firstAnswer";
import type { ListPage } from "../api";

/**
 * How long an answer a page asked for ahead of its piece counts as fresh, so the piece that is
 * mounted with it does not ask again.
 */
export const JUST_ASKED_MS = 5_000;

/**
 * A server list read page by page (`Page<T>` with an opaque cursor); "Show more" loads the next
 * page and the items of all loaded pages are shown together.
 */
export function usePagedList<P extends ListPage<unknown>>(
  queryKey: QueryKey,
  fetchPage: (cursor: string | undefined) => Promise<P>,
  enabled = true,
  /** Keeps the last list on screen while a new search loads, instead of a loading line. */
  keepPrevious = false,
  /** How long the answer counts as fresh for a further reader of the list. */
  staleTime = 0,
) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    staleTime,
    placeholderData: (previous: InfiniteData<P, string | undefined> | undefined) =>
      keepPrevious ? previous : undefined,
  });
  type T = P["items"][number];
  const items: T[] | undefined = query.data?.pages.flatMap((page) => page.items);
  // What a picker says: why there is no list, or why its next page did not come. A loaded list
  // that could not be loaded afresh is still good to choose from.
  const pickerError = query.data === undefined || query.isFetchNextPageError ? query.error : null;
  return {
    query,
    pickerError,
    /** The loaded items as picker options, with the paging a picker needs. */
    picker: (option: (item: T) => { id: string; label: string }) => ({
      options: items?.map(option),
      waiting: awaitsFirstAnswer(query),
      error: pickerError,
      onRetry: () => void query.refetch(),
      hasMore: query.hasNextPage,
      onMore: () => void query.fetchNextPage(),
      loadingMore: query.isFetchingNextPage,
    }),
    items,
    /** The first page, for what a list route answers next to its items (counts). */
    firstPage: query.data?.pages[0],
    hasMore: query.hasNextPage,
    loadMore: () => void query.fetchNextPage(),
    loadingMore: query.isFetchingNextPage,
  };
}

/**
 * An item of the lists under `queryKey` as it is stored now: what a change replaces is read when
 * it is sent, for the row it was made on may be older than the change before it. Only lists on
 * screen count, a page of them or a search; the others are not read again after a change.
 */
export function storedItem<T>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  match: (item: T) => boolean,
): T | undefined {
  for (const query of queryClient.getQueryCache().findAll({ queryKey, type: "active" })) {
    const data = query.state.data as
      | { pages?: readonly ListPage<T>[]; items?: readonly T[] }
      | undefined;
    const found = (data?.pages?.flatMap((page) => page.items) ?? data?.items)?.find(match);
    if (found !== undefined) return found;
  }
  return undefined;
}
