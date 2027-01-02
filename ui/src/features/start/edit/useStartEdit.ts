import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useReducer, useState } from "react";
import { isApiError } from "../../../api/client";
import type { StartPage, StartView } from "../../../api/generated/shapes";
import { createView, isStartView, resetView, saveView, startQuery } from "../api";
import { type Change, type Draft, documentOf, draftOf, type Rules, savableOver } from "./draft";
import { edited, editing, hasChanges } from "./history";

/** What a save came to. `conflict`: nothing was saved, and `conflict` of the hook has the view. */
export type Saved = "saved" | "unchanged" | "conflict";

/**
 * Customising one view: its draft with undo and redo, saving, and the two ways out of a conflict
 * with another device. Who follows a default gets a view of their own with the first save, named
 * `ownName`. How it looks is the page's business.
 */
export function useStartEdit(orgId: string, start: StartPage, view: StartView, ownName: string) {
  const queryClient = useQueryClient();
  const rules: Rules = { types: start.blockTypes, limits: start.limits };
  const [state, dispatch] = useReducer(edited, view.doc, (doc) => editing(draftOf(doc)));
  // What the next save is based on; another device's state once the person chose to replace it.
  const [stored, setStored] = useState(view);
  const [conflict, setConflict] = useState<StartView | null>(null);
  const { queryKey } = startQuery(orgId);

  /** The answer of a save, in the page and as the new start of the draft. */
  const take = async (saved: StartView) => {
    // An answer still on its way is from before the save.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, (page) =>
      page === undefined ? page : withView(page, saved),
    );
    setStored(saved);
    setConflict(null);
    dispatch({ kind: "load", draft: draftOf(saved.doc) });
  };

  /** Saves `draft` over the state `over` of the view; for a default, as a view of one's own. */
  const write = async (over: StartView, draft: Draft, name: string) => {
    const doc = documentOf(savableOver(draft, draftOf(over.doc), rules));
    await take(
      over.id === null
        ? await createView(orgId, { name, from: "default", doc })
        : await saveView(orgId, over.id, { version: over.version ?? 0, name, doc }),
    );
  };

  const saving = useMutation({
    mutationFn: async (over: StartView): Promise<Saved> => {
      if (over === stored && !hasChanges(state)) {
        return "unchanged";
      }
      try {
        await write(over, state.now, over.name ?? ownName);
        return "saved";
      } catch (error) {
        const current = isApiError(error, "version_conflict") ? error.current : undefined;
        if (!isStartView(current)) {
          throw error;
        }
        setConflict(current);
        return "conflict";
      }
    },
  });

  const resetting = useMutation({
    mutationFn: async (): Promise<(() => Promise<void>) | undefined> => {
      if (stored.id === null) {
        return undefined;
      }
      const before = stored;
      const page = await resetView(orgId, stored.id);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, page);
      const now = page.views.find((one) => one.id === stored.id) ?? page.views[0];
      if (now === undefined) {
        return undefined;
      }
      setStored(now);
      setConflict(null);
      dispatch({ kind: "load", draft: draftOf(now.doc) });
      return () => write(now, draftOf(before.doc), before.name ?? ownName);
    },
  });

  return {
    rules,
    draft: state.now,
    dirty: hasChanges(state),
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    change: (change: Change) => dispatch({ kind: "change", change, rules }),
    undo: () => dispatch({ kind: "undo" }),
    redo: () => dispatch({ kind: "redo" }),
    discard: () => dispatch({ kind: "load", draft: state.base }),
    save: () => saving.mutateAsync(stored),
    saving: saving.isPending,
    /**
     * Follows the default in effect again, or makes the view a copy of it. Answers how to take it
     * back; blocks that were no longer available do not come back with it.
     */
    reset: () => resetting.mutateAsync(),
    resetting: resetting.isPending,
    /** The view as another device saved it meanwhile. */
    conflict,
    keepMine: () => (conflict === null ? undefined : saving.mutateAsync(conflict)),
    loadOther: () => (conflict === null ? undefined : take(conflict)),
  };
}

/** The page with a saved view in place of its earlier state, or of the default. */
export function withView(page: StartPage, saved: StartView): StartPage {
  return {
    ...page,
    origin: "own",
    views:
      page.origin === "own"
        ? page.views.map((one) => (one.id === saved.id ? saved : one))
        : [saved],
  };
}
