import { useQueries } from "@tanstack/react-query";
import type { Person } from "./api";
import { personQuery } from "./people";

// Its own module: only the lists of members and accounts ask this, so the first page load, which
// shows the signed-in person's avatar, leaves it out.

/** Which of these people show a picture, for what can only be done to one. */
export function useWithPicture(ids: readonly string[], on: boolean): ReadonlySet<string> {
  return useQueries({
    queries: on ? ids.map((id) => personQuery(id)) : [],
    combine: withPicture,
  });
}

function withPicture(results: readonly { data: Person | undefined }[]): ReadonlySet<string> {
  return new Set(
    results.flatMap(({ data }) =>
      data === undefined || data.picture === null ? [] : [data.userId],
    ),
  );
}
