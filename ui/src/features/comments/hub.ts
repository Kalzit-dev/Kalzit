import { createContext, useContext, useSyncExternalStore } from "react";
import type { CommentAccess, CommentCounts, CommentThread, ThreadFilter, TimeSpan } from "./api";
import { CommentDrafts } from "./drafts";

/**
 * What the parts of a dashboard share about its comments: the counts for the marks on the panels
 * and the toolbar, and what the drawer shows. It is a store outside React's state, so a new comment
 * redraws the one mark it changes and never the dashboard. This file is all the dashboard page
 * loads of the comments; the rest (CommentsSync, CommentsDrawer) loads only where they are on.
 */
export interface CommentsState {
  counts: CommentCounts | null;
  access: CommentAccess | null;
  /** The drawer is open. */
  open: boolean;
  filter: ThreadFilter;
  /** The thread that is opened up, its panel tinted and its time shown there. */
  selected: string | null;
  /** What a link named, until its thread has arrived or the person selects one. */
  linked: string | null;
  /** The selected thread's panel and time, for the panel itself. */
  place: { panelId: string; span: TimeSpan | null } | null;
  /** What a new thread is about: a panel, or the whole dashboard (`null`). */
  target: string | null;
  /** Asks the drawer to take the focus: a new number per request. */
  focus: { at: "compose" | "list" | "thread"; request: number };
  /** Comments were switched off while the dashboard was open. */
  off: boolean;
}

const START: CommentsState = {
  counts: null,
  access: null,
  open: false,
  filter: { state: "open", panelId: null },
  selected: null,
  linked: null,
  place: null,
  target: null,
  focus: { at: "list", request: 0 },
  off: false,
};

export class CommentsHub {
  private state = START;
  private readonly listeners = new Set<() => void>();
  /** What was typed and not sent. */
  readonly drafts: CommentDrafts;

  constructor(drafts = new CommentDrafts()) {
    this.drafts = drafts;
  }

  get = (): CommentsState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(change: Partial<CommentsState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private focused(at: "compose" | "list" | "thread") {
    return { at, request: this.state.focus.request + 1 };
  }

  /** The whole dashboard's threads. */
  show(): void {
    this.set({
      open: true,
      filter: { state: "open", panelId: null },
      selected: null,
      place: null,
      target: null,
      focus: this.focused("list"),
    });
  }

  /** The threads of one panel (its mark), or a new one about it ("Comment" in its menu). */
  showPanel(panelId: string, at: "compose" | "list" = "list"): void {
    this.set({
      open: true,
      filter: { state: "open", panelId },
      selected: null,
      place: { panelId, span: null },
      target: panelId,
      focus: this.focused(at),
    });
  }

  /** Writes about something else; what was typed about the one before stays there. */
  compose(target: string | null): void {
    this.set({ target, focus: this.focused("compose") });
  }

  /** Opens one thread up, its panel tinted and its time shown there; `null` closes it again. */
  select(thread: CommentThread | null): void {
    const panelId = thread?.panelId ?? null;
    this.set({
      selected: thread?.id ?? null,
      linked: null,
      place: panelId === null ? null : { panelId, span: thread?.timeRange ?? null },
    });
  }

  /** One thread, from a link; the drawer selects it once it has arrived. */
  showThread(threadId: string): void {
    this.set({
      open: true,
      filter: { state: "open", panelId: null },
      selected: threadId,
      linked: threadId,
      place: null,
      target: null,
      focus: this.focused("thread"),
    });
  }

  close = (): void => {
    this.set({ open: false, selected: null, place: null });
  };
}

/** Absent where there are no comments: switched off, kiosk and TV, public pages. */
export const CommentsContext = createContext<CommentsHub | null>(null);

const nothing = () => () => undefined;

/** One value of the hub; the component is drawn again only when that value changes. */
function useHub<T>(hub: CommentsHub | null, read: (state: CommentsState) => T, none: T): T {
  const snapshot = () => (hub === null ? none : read(hub.get()));
  return useSyncExternalStore(hub?.subscribe ?? nothing, snapshot, snapshot);
}

export function useCommentsState(hub: CommentsHub): CommentsState {
  return useSyncExternalStore(hub.subscribe, hub.get, hub.get);
}

/** How many open threads the dashboard has, and whether its drawer is open; for the toolbar. */
export function useCommentsButton(): { hub: CommentsHub; open: boolean; count: number } | null {
  const hub = useContext(CommentsContext);
  const open = useHub(hub, (state) => state.open, false);
  const count = useHub(hub, (state) => state.counts?.open ?? 0, 0);
  const off = useHub(hub, (state) => state.off, false);
  return hub === null || off ? null : { hub, open, count };
}

/** How many open threads a panel has. */
export function usePanelComments(hub: CommentsHub | null, panelId: string): number {
  return useHub(hub, (state) => (state.off ? 0 : (state.counts?.panels[panelId] ?? 0)), 0);
}

/** Whether the reader may write comments here; false until it is known. */
export function useMayComment(hub: CommentsHub | null): boolean {
  return useHub(hub, (state) => !state.off && state.access?.mayWrite === true, false);
}

/** Whether the drawer is about this panel now, and the time of the selected thread on it. */
export function usePanelPlace(
  hub: CommentsHub | null,
  panelId: string,
): { chosen: boolean; span: TimeSpan | null } {
  const chosen = useHub(hub, (state) => state.open && state.place?.panelId === panelId, false);
  const span = useHub(hub, (state) => state.place?.span ?? null, null);
  return { chosen, span: chosen ? span : null };
}
