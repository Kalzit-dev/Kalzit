import { ApiError, isRecord } from "../../api/client";
import { orgPath, send } from "../datasources/api";

/*
 * Comments on dashboards and panels, as docs/api/comments.md specifies them. Texts and names come
 * from other people: they are shown through the safe Markdown only (CommentText.tsx).
 */

export const COMMENTS_KEY = "comments";

/** The most characters of a comment; a mention counts as one. */
export const MAX_COMMENT_CHARS = 4000;

export interface CommentPerson {
  id: string;
  name: string;
}

export interface Mention {
  kind: "user" | "team";
  id: string;
  /** `null` for a team the reader may not read about. */
  name: string | null;
}

export interface Comment {
  id: string;
  /** `null`: the account was deleted. */
  author: CommentPerson | null;
  text: string;
  mentions: Mention[];
  createdAt: number;
  editedAt: number | null;
  own: boolean;
  deletedAt: number | null;
  deletedBy: CommentPerson | null;
}

export interface TimeSpan {
  from: number;
  to: number;
}

export interface CommentThread {
  /** The id of the comment that opened it. */
  id: string;
  /** `null`: about the whole dashboard. */
  panelId: string | null;
  panelTitle: string | null;
  timeRange: TimeSpan | null;
  resolvedAt: number | null;
  resolvedBy: CommentPerson | null;
  comments: Comment[];
}

export interface CommentCounts {
  open: number;
  resolved: number;
  /** Open threads by panel. */
  panels: Record<string, number>;
}

/** Why the reader cannot write. */
export type ReadOnly = "permission" | "organization" | "trash";

export interface CommentAccess {
  mayWrite: boolean;
  readOnly: ReadOnly | null;
  /** May delete the comments of others. */
  mayModerate: boolean;
}

export interface CommentList extends CommentAccess {
  items: CommentThread[];
  nextCursor: string | null;
  counts: CommentCounts;
}

export interface ThreadAnswer {
  /** `null`: the thread is gone. */
  thread: CommentThread | null;
  counts: CommentCounts;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const strOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const num = (value: unknown): number => (typeof value === "number" ? value : 0);
const numOrNull = (value: unknown): number | null => (typeof value === "number" ? value : null);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function invalid(): never {
  throw new ApiError("invalid_response", 200, "unexpected comments response");
}

function parsePerson(value: unknown): CommentPerson | null {
  return isRecord(value) && typeof value.id === "string"
    ? { id: value.id, name: str(value.name) }
    : null;
}

function parseMention(value: unknown): Mention[] {
  return isRecord(value) &&
    typeof value.id === "string" &&
    (value.kind === "user" || value.kind === "team")
    ? [{ kind: value.kind, id: value.id, name: strOrNull(value.name) }]
    : [];
}

function parseComment(value: unknown): Comment[] {
  if (!isRecord(value) || typeof value.id !== "string") {
    return [];
  }
  return [
    {
      id: value.id,
      author: parsePerson(value.author),
      text: str(value.text),
      mentions: list(value.mentions).flatMap(parseMention),
      createdAt: num(value.createdAt),
      editedAt: numOrNull(value.editedAt),
      own: value.own === true,
      deletedAt: numOrNull(value.deletedAt),
      deletedBy: parsePerson(value.deletedBy),
    },
  ];
}

function parseThread(value: unknown): CommentThread | null {
  if (!isRecord(value) || typeof value.id !== "string") {
    return null;
  }
  const span = value.timeRange;
  const comments = list(value.comments).flatMap(parseComment);
  return comments.length === 0
    ? null
    : {
        id: value.id,
        panelId: strOrNull(value.panelId),
        panelTitle: strOrNull(value.panelTitle),
        timeRange: isRecord(span) ? { from: num(span.from), to: num(span.to) } : null,
        resolvedAt: numOrNull(value.resolvedAt),
        resolvedBy: parsePerson(value.resolvedBy),
        comments,
      };
}

function parseCounts(value: unknown): CommentCounts {
  if (!isRecord(value)) {
    return invalid();
  }
  const panels = Object.entries(isRecord(value.panels) ? value.panels : {});
  return {
    open: num(value.open),
    resolved: num(value.resolved),
    panels: Object.fromEntries(panels.map(([id, count]) => [id, num(count)])),
  };
}

const READ_ONLY: readonly ReadOnly[] = ["permission", "organization", "trash"];

function parseList(value: unknown): CommentList {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    return invalid();
  }
  return {
    items: value.items.map(parseThread).filter((thread) => thread !== null),
    nextCursor: strOrNull(value.nextCursor),
    counts: parseCounts(value.counts),
    mayWrite: value.mayWrite === true,
    readOnly: READ_ONLY.find((reason) => reason === value.readOnly) ?? null,
    mayModerate: value.mayModerate === true,
  };
}

function parseAnswer(value: unknown): ThreadAnswer {
  return isRecord(value)
    ? { thread: parseThread(value.thread), counts: parseCounts(value.counts) }
    : invalid();
}

const path = (orgId: string, dashboardId: string, ...rest: string[]) =>
  orgPath(orgId, "dashboards", dashboardId, "comments", ...rest);

export interface ThreadFilter {
  state: "open" | "resolved";
  /** Only the threads about this panel; `null` for all. */
  panelId: string | null;
}

export async function fetchThreads(
  orgId: string,
  dashboardId: string,
  filter: ThreadFilter & { limit: number; cursor?: string | null },
  signal?: AbortSignal,
): Promise<CommentList> {
  const params = new URLSearchParams({ state: filter.state, limit: String(filter.limit) });
  if (filter.panelId !== null) params.set("panelId", filter.panelId);
  if (filter.cursor != null) params.set("cursor", filter.cursor);
  return parseList(await send("GET", `${path(orgId, dashboardId)}?${params}`, undefined, signal));
}

export async function fetchThread(
  orgId: string,
  dashboardId: string,
  threadId: string,
  signal?: AbortSignal,
): Promise<ThreadAnswer> {
  return parseAnswer(await send("GET", path(orgId, dashboardId, threadId), undefined, signal));
}

export interface NewThread {
  text: string;
  panelId: string | null;
  timeRange: TimeSpan | null;
}

export async function createThread(
  orgId: string,
  dashboardId: string,
  input: NewThread,
): Promise<ThreadAnswer> {
  const body: Record<string, unknown> = { text: input.text };
  if (input.panelId !== null) body.panelId = input.panelId;
  if (input.timeRange !== null) body.timeRange = input.timeRange;
  return parseAnswer(await send("POST", path(orgId, dashboardId), body));
}

export async function answerThread(
  orgId: string,
  dashboardId: string,
  threadId: string,
  text: string,
): Promise<ThreadAnswer> {
  return parseAnswer(await send("POST", path(orgId, dashboardId), { text, threadId }));
}

export async function changeComment(
  orgId: string,
  dashboardId: string,
  commentId: string,
  text: string,
): Promise<ThreadAnswer> {
  return parseAnswer(await send("PATCH", path(orgId, dashboardId, commentId), { text }));
}

export async function deleteComment(
  orgId: string,
  dashboardId: string,
  commentId: string,
): Promise<ThreadAnswer> {
  return parseAnswer(await send("DELETE", path(orgId, dashboardId, commentId)));
}

/** Someone or a team that can be mentioned: only those who may read the dashboard. */
export interface Mentionable {
  kind: Mention["kind"];
  id: string;
  name: string;
  /** What a person does, in their own words; empty without. */
  job: string;
  /** How many people a team has. */
  members: number;
}

export async function searchMentionable(
  orgId: string,
  dashboardId: string,
  query: string,
): Promise<Mentionable[]> {
  const params = new URLSearchParams({ q: query });
  const answer = await send(
    "GET",
    `${orgPath(orgId, "dashboards", dashboardId, "mentionable")}?${params}`,
  );
  const found = isRecord(answer) ? answer : {};
  const parse = (kind: Mention["kind"]) => (value: unknown) =>
    isRecord(value) && typeof value.id === "string" && typeof value.name === "string"
      ? [{ kind, id: value.id, name: value.name, job: str(value.job), members: num(value.members) }]
      : [];
  return [
    ...list(found.people).flatMap(parse("user")),
    ...list(found.teams).flatMap(parse("team")),
  ];
}

export async function setResolved(
  orgId: string,
  dashboardId: string,
  threadId: string,
  resolved: boolean,
): Promise<ThreadAnswer> {
  const action = resolved ? "resolve" : "reopen";
  return parseAnswer(await send("POST", path(orgId, dashboardId, threadId, action)));
}
