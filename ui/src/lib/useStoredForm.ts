import { type Dispatch, type SetStateAction, useState } from "react";
import { keepTyped, sameValue } from "./keepTyped";

interface StoredFormOptions<S, F> {
  /** What the form was opened for, as read first; undefined for a new one. */
  read: S | undefined;
  /** The fields a new form starts with; those of `read` otherwise. */
  first: F;
  /** Unsaved fields kept from before (while another tab stood open), made on `read`. */
  typed?: F | undefined;
  fieldsOf: (stored: S) => F;
  /** Whether the person changed something that is not saved. */
  changed: (initial: F, draft: F) => boolean;
  /**
   * Whether the draft replaces something the server never tells (a token, a chat address): a newer
   * version may have replaced it too, which no field shows, so each one is a conflict.
   */
  unseen?: (draft: F) => boolean;
  /** The form took a stored version over: what was said about the old fields goes. */
  onTake?: () => void;
  /** How the fields typed while a save ran are kept; field by field unless given. */
  keep?: (current: F, sent: F, stored: F) => F;
}

export interface StoredForm<S, F> {
  /** The version the form was started from, which the next save is made on. */
  stored: S | undefined;
  /** Its fields: what the changes are counted from. */
  initial: F;
  draft: F;
  setDraft: Dispatch<SetStateAction<F>>;
  /** A newer version beside unsaved changes: the person chooses. */
  conflict: S | null;
  setConflict: Dispatch<SetStateAction<S | null>>;
  /** A save came back; what was typed while it ran stays as the next unsaved change. */
  onSaved: (saved: S, sent: F) => void;
  /** The form as this version is stored; what was changed goes, at the person's word. */
  startOver: (stored: S) => void;
  /** A newer version that an action beside the form answered with. */
  meet: (newer: S) => void;
  /** For every render that may look at what was read last (not while a save runs). */
  follow: (read: S | undefined) => void;
}

/**
 * The fields of a form for something the server stores under a version. Reading it again never
 * takes what the person typed: a newer version comes into the form only while nothing is changed;
 * otherwise it stands beside the form as a conflict. One that changed none of the fields (pausing
 * a rule, renewing a secret) is just the version the next save counts from, and one that holds what
 * the form holds (its own save, answered while another tab stood open) leaves nothing to choose.
 */
export function useStoredForm<S extends { version: number }, F extends object>({
  read,
  first,
  typed = first,
  fieldsOf,
  changed,
  unseen = () => false,
  onTake,
  keep = keepTyped,
}: StoredFormOptions<S, F>): StoredForm<S, F> {
  const [stored, setStored] = useState(read);
  const [initial, setInitial] = useState(first);
  const [draft, setDraft] = useState(typed);
  const [conflict, setConflict] = useState<S | null>(null);
  const [seen, setSeen] = useState(read);

  function startOver(version: S) {
    const fields = fieldsOf(version);
    setStored(version);
    setInitial(fields);
    setDraft(fields);
    setConflict(null);
    onTake?.();
  }

  function meet(newer: S) {
    if (stored === undefined || newer.version <= (conflict ?? stored).version) return;
    if (conflict === null && sameValue(fieldsOf(newer), initial) && !unseen(draft)) {
      setStored(newer);
    } else if (changed(initial, draft) && changed(fieldsOf(newer), draft)) {
      setConflict(newer);
    } else {
      startOver(newer);
    }
  }

  return {
    stored,
    initial,
    draft,
    setDraft,
    conflict,
    setConflict,
    onSaved: (saved, sent) => {
      const fields = fieldsOf(saved);
      setStored(saved);
      setInitial(fields);
      setDraft((current) => keep(current, sent, fields));
      setConflict(null);
    },
    startOver,
    meet,
    follow: (latest) => {
      if (latest === seen) return;
      setSeen(latest);
      if (latest !== undefined) meet(latest);
    },
  };
}
