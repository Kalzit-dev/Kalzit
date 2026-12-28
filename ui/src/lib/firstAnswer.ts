import type { UseQueryResult } from "@tanstack/react-query";

/**
 * Whether `read` was asked and has not answered yet, for what stands below something that still
 * grows (`shell/Held.tsx`). Over with the first failure, also while it is tried again: a page
 * never holds back the rest for a part that does not come. A read that is switched off owes
 * nothing.
 */
export function awaitsFirstAnswer(
  read: Pick<
    UseQueryResult<unknown, unknown>,
    "isPending" | "fetchStatus" | "failureCount" | "errorUpdateCount"
  >,
): boolean {
  return (
    read.isPending &&
    read.fetchStatus === "fetching" &&
    read.failureCount === 0 &&
    read.errorUpdateCount === 0
  );
}
