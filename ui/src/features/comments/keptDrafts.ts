import type { CommentDrafts } from "./drafts";

/** The drafts kept in this tab. Its own small module: signing out clears it without loading comments. */
export const kept = new Map<string, CommentDrafts>();

/** What was typed belongs to the account that typed it. */
export function forgetKeptDrafts(): void {
  kept.clear();
}
