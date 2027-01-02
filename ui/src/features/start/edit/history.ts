import { type Change, changed, type Draft, isSame, type Rules } from "./draft";

/** How many steps can be taken back (board Start089). */
export const MAX_STEPS = 50;

/** A view that is being customised, with what was changed before and what was taken back. */
export interface EditState {
  /** As it was when customising began, or was last saved. */
  readonly base: Draft;
  readonly now: Draft;
  readonly past: readonly Draft[];
  readonly future: readonly Draft[];
  /** The block whose settings are being typed, whose next such change is part of the same step. */
  readonly typing: string | null;
}

export type EditAction =
  | { kind: "change"; change: Change; rules: Rules }
  | { kind: "undo" }
  | { kind: "redo" }
  /** Starts over from another state of the view: it was saved, reset or changed elsewhere. */
  | { kind: "load"; draft: Draft };

export const editing = (draft: Draft): EditState => ({
  base: draft,
  now: draft,
  past: [],
  future: [],
  typing: null,
});

export function edited(state: EditState, action: EditAction): EditState {
  switch (action.kind) {
    case "load":
      return editing(action.draft);
    case "undo": {
      const before = state.past.at(-1);
      return before === undefined
        ? state
        : {
            ...state,
            now: before,
            past: state.past.slice(0, -1),
            future: [state.now, ...state.future],
            typing: null,
          };
    }
    case "redo": {
      const [next, ...future] = state.future;
      return next === undefined
        ? state
        : { ...state, now: next, past: [...state.past, state.now], future, typing: null };
    }
    case "change": {
      const { change, rules } = action;
      const now = changed(state.now, rules, change);
      if (now === state.now) {
        return state;
      }
      const typing = change.kind === "settings" && change.typing === true ? change.id : null;
      const joins = typing !== null && typing === state.typing;
      return {
        ...state,
        now,
        past: joins ? state.past : [...state.past, state.now].slice(-MAX_STEPS),
        future: [],
        typing,
      };
    }
  }
}

/** Whether there is something to save; steps that lead back to the start are nothing. */
export const hasChanges = (state: EditState) => !isSame(state.base, state.now);
