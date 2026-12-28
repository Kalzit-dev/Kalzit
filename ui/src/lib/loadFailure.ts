import type { UseQueryResult } from "@tanstack/react-query";
import { isApiError } from "../api/client";

/** A read that failed and has nothing to show. */
export interface LoadFailure {
  /** Null while it is asked again. */
  error: unknown;
  retry: () => void;
}

/**
 * Why `read` has no data, once it failed; null while it loads for the first time, and once it
 * answered (a later failure keeps what is there). It lasts from the first failure until an answer
 * arrives: the read is "pending" again whenever it is asked again (on "Try again", on a timer, when
 * another part of the page mounts), and a page that gave way to the wait each time would flash,
 * or mount and unmount its parts without end.
 */
export function loadFailure(
  read: Pick<
    UseQueryResult<unknown, unknown>,
    "data" | "isError" | "error" | "errorUpdateCount" | "refetch"
  >,
): LoadFailure | null {
  return read.data === undefined && (read.isError || read.errorUpdateCount > 0)
    ? { error: read.error, retry: () => void read.refetch() }
    : null;
}

/** Whether what was asked for is gone or closed to the person: asking again changes nothing. */
export function isMissing(error: unknown): boolean {
  return isApiError(error, "not_found") || isApiError(error, "forbidden");
}
