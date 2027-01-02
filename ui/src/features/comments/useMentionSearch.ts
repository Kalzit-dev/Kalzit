import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { isApiError } from "../../api/client";
import { type Mentionable, searchMentionable } from "./api";
import type { CommentsScope } from "./cache";

/** How long typing has to rest before a search is sent. */
export const SEARCH_REST_MS = 200;
/** The wait after "too many searches" when the server names none. */
export const SEARCH_PAUSE_MS = 5_000;

const NOBODY: readonly Mentionable[] = [];

export interface MentionSearch {
  found: readonly Mentionable[];
  /** What is found belongs to an earlier word: the answer to this one is on its way. */
  waiting: boolean;
  /** There were too many searches; the next one is sent by itself after a moment. */
  paused: boolean;
  failed: boolean;
}

/**
 * Who can be mentioned for what is typed (`null`: nothing is looked for). One search is on its way
 * at a time; what was typed meanwhile is the next one, and the words in between are never sent.
 */
export function useMentionSearch(
  { orgId, dashboardId }: CommentsScope,
  query: string | null,
): MentionSearch {
  const [asked, setAsked] = useState<string | null>(null);
  const search = useQuery({
    queryKey: ["mentionable", orgId, dashboardId, asked],
    queryFn: () => searchMentionable(orgId, dashboardId, asked ?? ""),
    enabled: asked !== null,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });
  const { isFetching, error, refetch } = search;
  const paused = isApiError(error) && error.status === 429;
  const pause = paused ? (error.retryAfterMs ?? SEARCH_PAUSE_MS) : 0;

  useEffect(() => {
    if (query === null || isFetching || (query === asked && !paused)) return;
    const timer = window.setTimeout(
      () => {
        if (query === asked) void refetch();
        else setAsked(query);
      },
      paused ? pause : SEARCH_REST_MS,
    );
    return () => window.clearTimeout(timer);
  }, [query, asked, isFetching, paused, pause, refetch]);

  const current = query !== null && query === asked && !isFetching && !search.isPlaceholderData;
  return {
    found: query === null ? NOBODY : (search.data ?? NOBODY),
    waiting: !current,
    paused,
    failed: search.isError && !paused,
  };
}
