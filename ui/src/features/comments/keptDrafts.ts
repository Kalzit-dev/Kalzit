import type { CommentDrafts } from "./drafts";

/** The drafts kept in this tab. Its own small module: signing out clears it without loading comments. */
export const kept = new Map<string, CommentDrafts>();

/** The place in `kept` of a person's drafts on a dashboard. */
export const keptKey = (userId: string, orgId: string, dashboardId: string) =>
  `${userId} ${orgId} ${dashboardId}`;

/** What was typed belongs to the account that typed it: all of it goes, or all but `userId`'s. */
export function forgetKeptDrafts(except?: string): void {
  for (const key of kept.keys()) {
    if (except === undefined || !key.startsWith(`${except} `)) {
      kept.delete(key);
    }
  }
}
