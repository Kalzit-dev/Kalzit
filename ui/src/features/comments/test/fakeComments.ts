import { error, type FakeArea, type FakeRequest, json } from "../../../test/fakeServer";
import type { Comment, CommentAccess, CommentThread, TimeSpan } from "../api";

/**
 * The comment routes of docs/api/comments.md for tests. Off by default, so other areas' tests see
 * no button and no request. The signed-in person is Ada (`TEST_USER`).
 */
export interface FakeCommentsState {
  /** `together.comments` of the organization. */
  on: boolean;
  access: CommentAccess;
  /** Newest first, as the server lists them. */
  threads: CommentThread[];
  /** Every request of these routes, as "METHOD path". */
  requests: string[];
  /** The bodies of what was written. */
  written: Record<string, unknown>[];
  /** What the search after "@" finds, whatever was typed. */
  mentionable: { people: Record<string, unknown>[]; teams: Record<string, unknown>[] };
  /** What was searched for. */
  searches: string[];
  /** Answers searches only once this is over. */
  holdSearch: Promise<unknown> | null;
  /** So many searches are refused as too many. */
  refuseSearches: number;
  /** The server answers writes only once this is over. */
  holdWrites: Promise<unknown> | null;
  /** The dashboard may not be read any more, or is gone. */
  lost: 403 | 404 | null;
  /** Refuses the next write. */
  refuse: { status: number; code: string; reason: string; params?: Record<string, string> } | null;
}

export const ADA = { id: "u1", name: "Ada Lovelace" };
export const JONAS = { id: "0b7c1f3e-5a77-4a53-9d0e-1f2a3b4c5d6e", name: "Jonas Brandt" };

export function fakeComment(id: string, text: string, rest: Partial<Comment> = {}): Comment {
  return {
    id,
    author: JONAS,
    text,
    mentions: [],
    createdAt: Date.now() - 3_600_000,
    editedAt: null,
    own: false,
    deletedAt: null,
    deletedBy: null,
    ...rest,
  };
}

export function fakeThread(
  id: string,
  comments: Comment[],
  rest: Partial<CommentThread> = {},
): CommentThread {
  return {
    id,
    panelId: null,
    panelTitle: null,
    timeRange: null,
    resolvedAt: null,
    resolvedBy: null,
    comments,
    ...rest,
  };
}

const refused = (status: number, body: Record<string, unknown>) =>
  json(status, { error: { message: "refused", ...body } });

export function commentsFake(): FakeArea<FakeCommentsState> {
  const state: FakeCommentsState = {
    on: false,
    access: { mayWrite: true, readOnly: null, mayModerate: false },
    threads: [],
    requests: [],
    written: [],
    mentionable: { people: [], teams: [] },
    searches: [],
    holdSearch: null,
    refuseSearches: 0,
    holdWrites: null,
    lost: null,
    refuse: null,
  };
  let nextId = 1;

  const counts = () => {
    const open = state.threads.filter((thread) => thread.resolvedAt === null);
    const panels: Record<string, number> = {};
    for (const { panelId } of open) {
      if (panelId !== null) panels[panelId] = (panels[panelId] ?? 0) + 1;
    }
    return { open: open.length, resolved: state.threads.length - open.length, panels };
  };
  const own = (text: unknown): Comment =>
    fakeComment(`new-${nextId++}`, String(text), { author: ADA, own: true, createdAt: Date.now() });
  const answer = (id: string, status = 200) =>
    json(status, {
      thread: state.threads.find((thread) => thread.id === id) ?? null,
      counts: counts(),
    });

  async function findPeople(query: string): Promise<Response> {
    state.searches.push(query);
    await state.holdSearch;
    if (state.refuseSearches > 0) {
      state.refuseSearches -= 1;
      return refused(429, {
        code: "rate_limited",
        reason: "comments.too_many_searches",
        retryAfterSecs: 1,
      });
    }
    return json(200, state.mentionable);
  }

  function handle({
    method,
    route,
    search,
    body,
  }: FakeRequest): Response | undefined | Promise<Response> {
    const [area, , routes, id, action] = route.split("/").slice(4);
    if (area === "dashboards" && routes === "mentionable") {
      return findPeople(search.get("q") ?? "");
    }
    if (area !== "dashboards" || routes !== "comments") return undefined;
    state.requests.push(`${method} ${route}`);
    if (state.lost !== null) {
      return error(state.lost, state.lost === 403 ? "forbidden" : "not_found");
    }
    if (!state.on) return refused(409, { code: "conflict", reason: "comments.off" });
    if (method === "GET" && id === undefined) {
      const wanted = state.threads.filter(
        (thread) =>
          (thread.resolvedAt !== null) === (search.get("state") === "resolved") &&
          (search.get("panelId") ?? thread.panelId) === thread.panelId,
      );
      const from = Number(search.get("cursor") ?? 0);
      const to = from + Number(search.get("limit") ?? 50);
      return json(200, {
        items: wanted.slice(from, to),
        nextCursor: to < wanted.length ? String(to) : null,
        counts: counts(),
        ...state.access,
      });
    }
    if (method === "GET") {
      const found = state.threads.some((thread) => thread.id === id);
      return found ? answer(id ?? "") : error(404, "not_found");
    }
    if (state.refuse !== null) {
      const { status, ...rest } = state.refuse;
      state.refuse = null;
      return refused(status, rest);
    }
    state.written.push(body);
    if (method === "POST" && id === undefined) {
      const comment = own(body.text);
      const thread = state.threads.find((other) => other.id === body.threadId);
      if (thread !== undefined) {
        thread.comments = [...thread.comments, comment];
        return answer(thread.id, 201);
      }
      const panelId = typeof body.panelId === "string" ? body.panelId : null;
      const timeRange = (body.timeRange as TimeSpan | undefined) ?? null;
      state.threads.unshift(fakeThread(comment.id, [comment], { panelId, timeRange }));
      return answer(comment.id, 201);
    }
    const thread = state.threads.find((other) =>
      other.comments.some((comment) => comment.id === id),
    );
    if (thread === undefined) return error(404, "not_found");
    if (action !== undefined) {
      const done = action === "resolve";
      thread.resolvedAt = done ? Date.now() : null;
      thread.resolvedBy = done ? ADA : null;
      return answer(thread.id);
    }
    thread.comments = thread.comments.map((comment) =>
      comment.id !== id
        ? comment
        : method === "DELETE"
          ? { ...comment, text: "", deletedAt: Date.now(), deletedBy: ADA }
          : { ...comment, text: String(body.text), editedAt: Date.now() },
    );
    if (thread.comments.every((comment) => comment.deletedAt !== null)) {
      state.threads = state.threads.filter((other) => other !== thread);
    }
    return answer(thread.id);
  }

  return {
    state,
    handle: (request) => {
      const held = request.method === "GET" ? null : state.holdWrites;
      const done = handle(request);
      return held === null || done === undefined ? done : held.then(() => done);
    },
  };
}
