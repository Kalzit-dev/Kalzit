import { hashKey, type QueryKey, type UseQueryResult, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { isApiError } from "../api/client";

/** A read that failed and has nothing to show. */
export interface LoadFailure {
  /** Null while it is asked again. */
  error: unknown;
  retry: () => void;
}

/** What the rules below need of a read: the answer of `useQuery` or `useInfiniteQuery`. */
type Read = Pick<
  UseQueryResult<unknown, unknown>,
  "data" | "isError" | "error" | "errorUpdateCount"
> & { refetch: () => unknown };

/**
 * Why `read` has no data, once it failed; null while it loads for the first time, and once it
 * answered (a later failure keeps what is there). It lasts from the first failure until an answer
 * arrives: the read is "pending" again whenever it is asked again (on "Try again", on a timer, when
 * another part of the page mounts), and a page that gave way to the wait each time would flash,
 * or mount and unmount its parts without end.
 */
export function loadFailure(read: Read): LoadFailure | null {
  return read.data === undefined && (read.isError || read.errorUpdateCount > 0)
    ? { error: read.error, retry: () => void read.refetch() }
    : null;
}

/**
 * The failure that takes a page's place, or null while the page stays. One rule for every page
 * (bug hunt 0.9.2: SHELL-4, DASH-3, DASH-26): what was read once stays on screen when reading it
 * again fails, for someone may be working in it; only the server's word that it is gone or closed
 * to the person takes it away. Ask this before `isPending`, in place of `isError`.
 */
export function pageFailure(read: Read): LoadFailure | null {
  return (
    loadFailure(read) ??
    (read.isError && isMissing(read.error)
      ? { error: read.error, retry: () => void read.refetch() }
      : null)
  );
}

/**
 * `pageFailure` for a page that shows `read` of `queryKey`. What the server says is gone or closed
 * to the person is also dropped from the cache, so a later failure of another kind (a lost
 * connection) does not bring the old content back.
 */
export function usePageFailure(read: Read, queryKey: QueryKey): LoadFailure | null {
  const queryClient = useQueryClient();
  const hash = hashKey(queryKey);
  const closed = read.data !== undefined && read.isError && isMissing(read.error);
  useEffect(() => {
    if (closed) {
      queryClient.getQueryCache().get(hash)?.setState({ data: undefined });
    }
  }, [closed, queryClient, hash]);
  return pageFailure(read);
}

/** Whether what was asked for is gone or closed to the person: asking again changes nothing. */
export function isMissing(error: unknown): boolean {
  return isApiError(error, "not_found") || isApiError(error, "forbidden");
}
