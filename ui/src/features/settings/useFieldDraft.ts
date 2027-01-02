import { useState } from "react";

/**
 * The text of a settings field that applies when it is left or Enter is pressed. It follows the
 * stored value, except over what was typed since the person's own last save: text typed while the
 * value before it is being saved stays, and so does one whose save failed. A value someone else
 * stored meanwhile replaces text that was not sent, so that it is not overwritten unseen. `reset` names what gives every draft up (another
 * language, a value discarded on purpose).
 */
export function useFieldDraft({
  stored,
  current,
  textOf,
  reset,
}: {
  stored: unknown;
  /** The stored value, or the one it gets with the save that is on its way. */
  current: unknown;
  textOf: (value: unknown) => string;
  reset: string;
}) {
  const [state, setState] = useState(() => ({
    draft: textOf(stored),
    stored,
    reset,
    /** Typed since the last commit. */
    typed: false,
    /** What was committed last, as JSON; null once it may be sent again. */
    sent: null as string | null,
  }));
  let now = state;
  if (state.stored !== stored || state.reset !== reset) {
    const keeps =
      state.reset === reset &&
      (JSON.stringify(current) !== JSON.stringify(stored) ||
        (state.typed && state.sent === JSON.stringify(stored)));
    now = {
      ...state,
      stored,
      reset,
      ...(keeps ? {} : { draft: textOf(current), typed: false }),
    };
    setState(now);
  }
  return {
    draft: now.draft,
    type: (draft: string) => setState((was) => ({ ...was, draft, typed: true })),
    /**
     * Whether `value` is to be saved. Leaving a field sends what Enter sent before it (a refused
     * value, one in the conflict dialog) only when something was typed since; Enter always asks.
     */
    commit: (value: unknown, entered: boolean): boolean => {
      const sent = JSON.stringify(value);
      setState((was) => ({ ...was, typed: false, sent }));
      return sent !== JSON.stringify(current) && (entered || now.typed || now.sent !== sent);
    },
    /** The save failed for another reason than the value: leaving the field sends it again. */
    retry: () => setState((was) => ({ ...was, sent: null })),
  };
}
