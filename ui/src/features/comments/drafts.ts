import { useSyncExternalStore } from "react";
import type { TimeSpan } from "./api";
import { type MentionDraft, withoutSent } from "./mentionText";

/** One text being written: what was typed, the time that goes with it, and how sending stands. */
export interface Writing {
  /** What was typed; `null` before the first key. */
  draft: MentionDraft | null;
  /** The time a new thread carries. */
  span: TimeSpan | null;
  /** What is on its way to the server. */
  sending: { draft: MentionDraft; span: TimeSpan | null } | null;
  /** Why the last try failed, until something is typed. */
  error: unknown;
}

const NOTHING: Writing = { draft: null, span: null, sending: null, error: null };

/** The place of a new thread's text: one per panel, and one for the whole dashboard (`null`). */
export const newPlace = (panelId: string | null) => `new:${panelId ?? ""}`;

/**
 * What was typed about one dashboard and not sent, by place (`newPlace`, `answer:<thread>`,
 * `edit:<comment>`). It stands outside the drawer, which goes when it is closed: a text stays until
 * it is sent, and one on its way is not sent again by a drawer opened anew.
 */
export class CommentDrafts {
  private readonly writings = new Map<string, Writing>();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get(place: string): Writing {
    return this.writings.get(place) ?? NOTHING;
  }

  set(place: string, change: Partial<Writing>): void {
    const next = { ...this.get(place), ...change };
    if (Object.values(next).every((value) => value === null)) {
      this.writings.delete(place);
    } else {
      this.writings.set(place, next);
    }
    for (const listener of this.listeners) {
      listener();
    }
  }

  forget(place: string): void {
    this.set(place, NOTHING);
  }

  /**
   * It arrived: takes away what was sent and keeps what was typed since. A changed comment is sent
   * as a whole, so a text typed on is the next change. Answers whether something is left.
   */
  sent(place: string, whole: boolean): boolean {
    const { draft, span, sending } = this.get(place);
    if (sending === null) return draft !== null;
    const left =
      draft === null || draft === sending.draft
        ? null
        : whole
          ? draft
          : withoutSent(draft, sending.draft);
    this.set(place, {
      draft: left,
      span: span === sending.span ? null : span,
      sending: null,
      error: null,
    });
    return left !== null;
  }

  failed(place: string, error: unknown): void {
    if (this.get(place).sending !== null) this.set(place, { sending: null, error });
  }
}

/** One value of a place; the component is drawn again only when that value changes. */
export function useWriting<T>(
  drafts: CommentDrafts,
  place: string,
  read: (writing: Writing) => T,
): T {
  const snapshot = () => read(drafts.get(place));
  return useSyncExternalStore(drafts.subscribe, snapshot, snapshot);
}

/** Whether something is typed, or on its way, at a place. */
export const isWriting = (writing: Writing) => writing !== NOTHING;

const kept = new Map<string, CommentDrafts>();

/** A person's drafts on a dashboard, for as long as this tab is open: leaving it loses no text. */
export function keptDrafts(userId: string, orgId: string, dashboardId: string): CommentDrafts {
  const key = `${userId} ${orgId} ${dashboardId}`;
  const known = kept.get(key) ?? new CommentDrafts();
  kept.set(key, known);
  return known;
}

/** For tests, which share this module. */
export function forgetKeptDrafts(): void {
  kept.clear();
}
