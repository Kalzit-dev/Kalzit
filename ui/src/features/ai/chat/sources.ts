import { useQuery } from "@tanstack/react-query";
import { datasourcesQuery } from "../../datasources/api";
import { useAiReadableList } from "../source/useAiReadable";

/** A source the person may read. */
export interface AskSource {
  id: string;
  name: string;
  kind: string;
  /** AI may read it (the source's opt-in). */
  open: boolean;
  mayQuery: boolean;
}

/** Whether it is known which sources there are, and which of them are open to AI. */
export type SourcesState = "loading" | "failed" | "ready";

/** The sources the person may read, by name; `retry` loads what failed again. */
export function useAskSources(orgId: string): {
  sources: AskSource[];
  state: SourcesState;
  retry: () => void;
} {
  const all = useQuery(datasourcesQuery(orgId));
  const readable = useAiReadableList(orgId);
  const lists = [all, readable];
  const open = new Set(readable.data ?? []);
  const sources = (all.data ?? [])
    .filter((source) => source.access?.read === true || source.access?.query === true)
    .map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.kind,
      open: open.has(source.id),
      mayQuery: source.access?.query === true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    sources,
    state: lists.every((list) => list.data !== undefined)
      ? "ready"
      : lists.some((list) => list.isError)
        ? "failed"
        : "loading",
    retry: () => {
      for (const list of lists) {
        if (list.isError) {
          void list.refetch();
        }
      }
    },
  };
}

/** The sources the next question goes to. */
export interface SourceChoice {
  /** The chosen ones, as the composer shows them. */
  chosen: readonly string[];
  /**
   * What the question sends: these, every open source (none named), or nothing said
   * (`undefined`), which leaves a chat the choice the server holds for it.
   */
  send: readonly string[] | undefined;
  /** What a new chat begins with; `undefined` while that is not known. */
  create: readonly string[] | undefined;
  /** Why nothing can be asked now: the lists are not there, or no source is chosen. */
  blocked?: Exclude<SourcesState, "ready"> | "none" | undefined;
}

/**
 * Which sources the next question goes to. The server reads an empty list as "every source open to
 * AI", so an empty one is sent only where that is what the person sees: both lists are there and
 * nothing narrower was picked here or is stored with the chat. A choice whose sources are all gone
 * asks nothing instead of everything.
 */
export function choiceOf({
  sources,
  state,
  picked,
  stored,
  isNew,
}: {
  sources: readonly AskSource[];
  state: SourcesState;
  /** Picked on this page, or by the link that led here. */
  picked: readonly string[] | null;
  /** The choice stored with the chat, none for all; `undefined` while the chat loads. */
  stored: readonly string[] | undefined;
  /** The chat begins with this question. */
  isNew: boolean;
}): SourceChoice {
  if (stored === undefined) {
    return { chosen: picked ?? [], send: undefined, create: undefined, blocked: "loading" };
  }
  const open = sources.filter((source) => source.open).map((source) => source.id);
  const narrower = picked ?? (stored.length > 0 ? stored : null);
  if (narrower === null) {
    return state === "ready"
      ? { chosen: open, send: [], create: [] }
      : {
          chosen: open,
          send: undefined,
          create: undefined,
          blocked: isNew ? state : undefined,
        };
  }
  // Chosen sources the person can no longer pick (deleted, out of reach) drop out.
  const known =
    state === "ready"
      ? narrower.filter((id) => sources.some((source) => source.id === id))
      : narrower;
  if (known.length === 0) {
    return { chosen: known, send: undefined, create: undefined, blocked: "none" };
  }
  // All of several picked by hand: also one that is opened later.
  const all =
    state === "ready" &&
    picked !== null &&
    open.length > 1 &&
    open.every((id) => known.includes(id));
  const ids = all ? [] : known;
  return { chosen: known, send: ids, create: ids };
}
