import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { sizeObserver } from "../../../lib/quietResizeObserver";

/** How far from the end still counts as reading the end, in px. */
const NEAR_PX = 32;

/** What gets taller by the reader's own hand: a tool call that opens, a result in another view. */
const OPENS = "summary, .ask-result-card";

/** The box `end` scrolls in: the conversation itself on a desktop, the page elsewhere. */
function scrollerOf(end: HTMLElement): HTMLElement {
  for (let box = end.parentElement; box !== null; box = box.parentElement) {
    const { overflowY } = getComputedStyle(box);
    if ((overflowY === "auto" || overflowY === "scroll") && box.scrollHeight > box.clientHeight) {
      return box;
    }
  }
  return document.documentElement;
}

/** How far the end lies below what the box shows; negative while it is in view. */
function below(end: HTMLElement, box: HTMLElement): number {
  const bottom =
    box === document.documentElement
      ? window.innerHeight
      : box.getBoundingClientRect().top + box.clientHeight;
  return end.getBoundingClientRect().bottom - bottom;
}

/** Where someone reads who scrolled up, so the same chat drawn anew opens there. */
export interface ReadingPlace {
  chatId: string;
  top: number;
}

/**
 * Keeps the end of a conversation in view while its content grows, for whatever reason it grows
 * (words of the same paragraph, a table that is drawn, the row under a finished answer), as long
 * as the reader is at the end. Scrolling up stops it, and so does opening something in it, which
 * would leave the view upwards; scrolling back to the end starts it again. A reader below the end
 * (a phone's page goes on with the composer and the side pane) is left there.
 *
 * `content` is the box that grows with the conversation, `end` an element after its last part.
 * `place`: read once when the conversation is drawn, for a reader who had scrolled up.
 */
export function useFollowEnd(
  content: RefObject<HTMLElement | null>,
  end: RefObject<HTMLElement | null>,
  chatId: string | undefined,
  place: RefObject<ReadingPlace | null>,
): {
  /** Goes to the end and follows it from now on: the person asked something. */
  follow: () => void;
  /** Keeps the place of a reader who scrolled up for the chat about to be drawn anew. */
  keepPlace: (chatId: string) => void;
} {
  const following = useRef(true);
  const last = useRef<{ box: HTMLElement; top: number } | null>(null);

  useLayoutEffect(() => {
    const kept = place.current;
    if (kept === null || kept.chatId !== chatId || end.current === null) return;
    place.current = null;
    following.current = false;
    const box = scrollerOf(end.current);
    box.scrollTop = kept.top;
    last.current = { box, top: box.scrollTop };
  }, [chatId, end, place]);

  useEffect(() => {
    if (content.current === null || typeof ResizeObserver === "undefined") return;
    const thread = content.current;
    // Reported before the frame is painted, so the growth and the scroll show together.
    const growth = sizeObserver(() => {
      if (!following.current || end.current === null) return;
      // Only down to the end: one that is in view or above it needs no scroll.
      if (below(end.current, scrollerOf(end.current)) > 0) {
        end.current.scrollIntoView?.({ block: "nearest" });
      }
    });
    growth.observe(thread);
    // The room for the conversation shrinks when the composer grows (a picker, a longer question).
    if (thread.parentElement !== null) growth.observe(thread.parentElement);

    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(OPENS) !== null) {
        following.current = false;
      }
    };
    // Enter and Space on a control are clicks too. Captured: before the control acts on it.
    thread.addEventListener("click", onClick, { capture: true });

    const onScroll = (event: Event) => {
      if (end.current === null) return;
      const box = scrollerOf(end.current);
      const scrolled = event.target === document ? document.documentElement : event.target;
      if (scrolled !== box) return;
      const top = box.scrollTop;
      const up = last.current?.box === box && top < last.current.top;
      last.current = { box, top };
      const gap = below(end.current, box);
      // Growth moves the end away without the reader doing anything: only a move up lets go.
      if (up) following.current = gap <= 1;
      else if (gap <= NEAR_PX) following.current = true;
    };
    // Captured: the scroll events of a box inside the page do not bubble.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      growth.disconnect();
      thread.removeEventListener("click", onClick, { capture: true });
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [content, end]);

  return {
    follow: () => {
      following.current = true;
      // "end", not "nearest": an end above the window would come to its top edge.
      end.current?.scrollIntoView?.({ block: "end" });
    },
    keepPlace: (id) => {
      place.current =
        following.current || end.current === null
          ? null
          : { chatId: id, top: scrollerOf(end.current).scrollTop };
    },
  };
}
