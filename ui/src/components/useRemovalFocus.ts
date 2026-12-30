import { type RefObject, type SyntheticEvent, useLayoutEffect, useRef } from "react";

/**
 * Keeps the keyboard's place in a list whose entries can be taken away: when an entry leaves and
 * the focus was lost with it, the focus goes to the button of the entry that took its place, else
 * to what comes `after` the last one. It works at once and after a save. Give what it returns to
 * the list's `onFocusCapture` and `onClickCapture`; `buttons` selects one button per entry.
 */
export function useRemovalFocus(
  listRef: RefObject<HTMLElement | null>,
  buttons: string,
  after: () => HTMLElement | null | undefined,
): (event: SyntheticEvent<HTMLElement>) => void {
  // The entry that had the focus last, and how many there were.
  const place = useRef<{ index: number; count: number } | null>(null);
  const all = () => [...(listRef.current?.querySelectorAll<HTMLElement>(buttons) ?? [])];

  useLayoutEffect(() => {
    const last = place.current;
    if (last === null) {
      return;
    }
    const left = all();
    if (left.length >= last.count) {
      return;
    }
    place.current = null;
    // Moved on already, on purpose: it stays there.
    if (document.activeElement === null || document.activeElement === document.body) {
      (left[Math.min(last.index, left.length - 1)] ?? after())?.focus();
    }
  });

  return (event) => {
    const { target, currentTarget } = event;
    const index = [...currentTarget.children].findIndex(
      (entry) => target instanceof Node && entry.contains(target),
    );
    if (index !== -1) {
      place.current = { index, count: all().length };
    }
  };
}
