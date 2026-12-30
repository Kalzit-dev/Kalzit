import { type KeyboardEvent, useId, useState } from "react";
import { isComposingKey } from "../lib/ime";

/** What the list needs to know of an entry; the rest of it is the caller's (`renderOption`). */
export interface ComboboxOption {
  /** Tells the entries of one list apart. */
  key: string;
  /** Listed, but it cannot be chosen now; its text says why. */
  disabled?: boolean | undefined;
  /** Can be chosen, but does not fit now: its name is muted. */
  dim?: boolean | undefined;
}

export interface ComboboxGroup<T extends ComboboxOption> {
  key: string;
  /** Names the group above its entries; a list without groups has one group and no heading. */
  heading?: string | undefined;
  options: readonly T[];
}

export interface ComboboxSettings<T extends ComboboxOption> {
  /** The entries in the order they stand in. */
  groups: readonly ComboboxGroup<T>[];
  /** Enter on the active entry, or a click on one. Never called for a disabled entry. */
  onChoose: (option: T) => void;
  /** What was searched: when it changes, the first entry is the active one again. */
  search: string;
  /** Whether the list shows. A list that is always there leaves it out. */
  open?: boolean | undefined;
  /** The arrow keys on a closed list open it. */
  onOpen?: (() => void) | undefined;
  /**
   * What Escape does here (close the list, empty the field). Left out while there is nothing to
   * do, so Escape reaches the dialog or page around it.
   */
  onEscape?: (() => void) | undefined;
  /**
   * For a list that shows what is chosen next to it (a preview, a place on a canvas): the key of
   * the chosen entry, or null. The arrow keys then choose at once, passing over disabled entries,
   * and the pointer chooses with a click only.
   */
  selected?: string | null | undefined;
}

export interface ComboboxState<T extends ComboboxOption> {
  groups: readonly ComboboxGroup<T>[];
  open: boolean;
  /** Whether the active entry is the chosen one (`selected`). */
  selects: boolean;
  /** The entry Enter chooses. */
  active: T | undefined;
  listId: string;
  optionId: (option: T) => string;
  choose: (option: T) => void;
  /** The pointer is over an entry. */
  point: (option: T) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * The state and the keys of a search field with its list (the ARIA combobox): the focus stays in
 * the field, the arrow keys move through the entries and around the ends, Enter chooses. Give the
 * result to `ComboboxField` and `ComboboxList`.
 */
export function useCombobox<T extends ComboboxOption>({
  groups,
  onChoose,
  search,
  open = true,
  onOpen,
  onEscape,
  selected,
}: ComboboxSettings<T>): ComboboxState<T> {
  const id = useId();
  // The active entry belongs to one search; after another one the list starts at its best hit.
  const [moved, setMoved] = useState<{ key: string; search: string } | null>(null);
  const options = groups.flatMap((group) => group.options);
  const selects = selected !== undefined;
  const wanted = selects ? selected : moved?.search === search ? moved.key : null;
  const found = options.find((option) => option.key === wanted);
  const active = selects ? found : (found ?? options[0]);
  const optionId = (option: T) => `${id}-${encodeURIComponent(option.key)}`;

  function choose(option: T) {
    if (option.disabled !== true) {
      onChoose(option);
    }
  }

  function step(by: 1 | -1) {
    const reachable = selects ? options.filter((option) => option.disabled !== true) : options;
    const count = reachable.length;
    if (count === 0) {
      return;
    }
    const at = active === undefined ? -1 : reachable.indexOf(active);
    const next = reachable[at === -1 ? (by === 1 ? 0 : count - 1) : (at + by + count) % count];
    if (next === undefined) {
      return;
    }
    if (selects) {
      onChoose(next);
    } else {
      setMoved({ key: next.key, search });
    }
    // The focus stays in the field, so the list follows the active entry itself.
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: "nearest" });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter and Escape confirm or cancel an input method's candidate first.
    if (event.defaultPrevented || isComposingKey(event)) {
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (open) {
        event.preventDefault();
        step(event.key === "ArrowDown" ? 1 : -1);
      } else if (onOpen !== undefined) {
        event.preventDefault();
        onOpen();
      }
    } else if (event.key === "Enter") {
      if (open && active !== undefined) {
        event.preventDefault();
        choose(active);
      }
    } else if (event.key === "Escape" && onEscape !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  }

  return {
    groups,
    open,
    selects,
    active,
    listId: `${id}-list`,
    optionId,
    choose,
    point: (option) => {
      if (!selects && option !== active) {
        setMoved({ key: option.key, search });
      }
    },
    onKeyDown,
  };
}
