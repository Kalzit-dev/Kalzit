import { type RefCallback, useCallback, useState } from "react";

export interface ScrollStop {
  /** For the box that scrolls. */
  ref: RefCallback<HTMLElement>;
  /** Whether its content is larger than the box now. */
  overflows: boolean;
  /** Which way it is larger: wider than the box, higher than the box. */
  wide: boolean;
  tall: boolean;
  /**
   * To spread on the box: in the tab order while it scrolls, its focus ring drawn inside, and
   * with `name` a named group.
   */
  stop: {
    tabIndex?: 0;
    "data-scroll-stop"?: "";
    role?: "group";
    "aria-label"?: string;
    "aria-labelledby"?: string;
  };
}

/** What a screen reader calls the box: words, or the id of the element that shows them. */
export type ScrollStopName = { label: string } | { labelledBy: string };

type ScrollStopOptions =
  /** A block of text (`pre`), which has no role or name of its own: it needs one to be a stop. */
  | { text: true; name: ScrollStopName; sideways?: boolean }
  | { text?: false; name?: undefined; sideways?: boolean };

/**
 * Lets the keyboard scroll a box that scrolls on its own (WCAG 2.1.1): while its content is
 * larger than the box, Tab reaches it and the arrow keys move it. The box needs a name (a label
 * or its heading), given as `name` for `text`. `text` also watches text that changes in place;
 * `sideways` counts only the width, for a box that grows with its content's height.
 */
export function useScrollStop({
  text = false,
  name,
  sideways = false,
}: ScrollStopOptions = {}): ScrollStop {
  const [wide, setWide] = useState(false);
  const [tall, setTall] = useState(false);
  const overflows = wide || (!sideways && tall);
  const ref = useCallback(
    (box: HTMLElement | null) => {
      if (box === null || typeof ResizeObserver === "undefined") {
        return undefined;
      }
      const check = () => {
        setWide(box.scrollWidth > box.clientWidth + 1);
        setTall(box.scrollHeight > box.clientHeight + 1);
      };
      const resize = new ResizeObserver(check);
      // The box and what it holds now: content that replaces a loading state is watched too.
      const watch = () => {
        resize.disconnect();
        resize.observe(box);
        for (const child of box.children) {
          resize.observe(child);
        }
        // It reports each of them once after the next layout, which is the first look: read here,
        // while a page is built, the browser would lay it out once more for every box.
      };
      const added =
        typeof MutationObserver === "undefined" ? undefined : new MutationObserver(watch);
      added?.observe(box, { childList: true, characterData: text, subtree: text });
      watch();
      // A font that arrives after the first look makes text narrower or wider, but neither the box
      // nor the `code` in it changes its own size: the observer does not see it.
      const fonts = typeof document === "undefined" ? undefined : document.fonts;
      fonts?.addEventListener?.("loadingdone", check);
      return () => {
        fonts?.removeEventListener?.("loadingdone", check);
        resize.disconnect();
        added?.disconnect();
      };
    },
    [text],
  );
  if (!overflows) {
    return { ref, overflows, wide, tall, stop: {} };
  }
  const named =
    name === undefined
      ? {}
      : "label" in name
        ? ({ role: "group", "aria-label": name.label } as const)
        : ({ role: "group", "aria-labelledby": name.labelledBy } as const);
  return { ref, overflows, wide, tall, stop: { tabIndex: 0, "data-scroll-stop": "", ...named } };
}
