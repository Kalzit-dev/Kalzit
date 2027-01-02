import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";

/** Whether the window is at least this wide; false where there is no matchMedia. */
export function useWindowFrom(rem: number): boolean {
  const query = `(width >= ${rem}rem)`;
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener("change", onChange);
      return () => list?.removeEventListener("change", onChange);
    },
    () => window.matchMedia?.(query).matches === true,
    () => false,
  );
}

/**
 * Where a person reads in a conversation (board Ask091, frame 4): a question that was asked moves
 * to the top and stays there while its answer grows below it; the page never scrolls away from
 * what is being read. Once the end is more than a screen away, `endAway` offers the way there.
 *
 * `topKey` changes with every question to move to the top (asked now, or the last one of a chat
 * that was opened); undefined leaves the page where it is.
 */
export function useReadingPlace(topKey: string | undefined) {
  const [top, setTop] = useState<HTMLElement | null>(null);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const [endAway, setEndAway] = useState(false);

  const show = useEffectEvent(() => {
    top?.scrollIntoView?.({ block: "start", behavior: "instant" });
  });
  useEffect(() => {
    if (topKey !== undefined && top !== null) {
      show();
    }
  }, [topKey, top]);

  useEffect(() => {
    if (end === null || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => setEndAway(entries.at(-1)?.isIntersecting === false),
      // One more screen below the window still counts as near.
      { rootMargin: "0px 0px 100% 0px" },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [end]);

  return {
    topRef: setTop,
    endRef: setEnd,
    endAway,
    toEnd: () => end?.scrollIntoView?.({ block: "end", behavior: "instant" }),
  };
}

/**
 * The turn of the conversation that is being read: the one at a line a third down the window. The
 * turns are the elements with `data-place` in `list`; `undefined` until one was seen.
 */
export function usePlaceInView(
  list: HTMLElement | null,
  turns: number,
  enabled: boolean,
): number | undefined {
  const [place, setPlace] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!enabled || turns === 0 || list === null || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const now = entries.findLast((entry) => entry.isIntersecting);
        if (now?.target instanceof HTMLElement) {
          setPlace(Number(now.target.dataset.place));
        }
      },
      { rootMargin: "-33% 0px -66% 0px" },
    );
    for (const turn of list.querySelectorAll("[data-place]")) {
      observer.observe(turn);
    }
    return () => observer.disconnect();
  }, [list, turns, enabled]);
  return place;
}
