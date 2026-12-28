import { type RefCallback, useCallback, useState } from "react";

export interface ScrollStop {
  /** For the box that scrolls. */
  ref: RefCallback<HTMLElement>;
  /** Whether its content is larger than the box now. */
  overflows: boolean;
  /** To spread on the box: in the tab order while it scrolls, its focus ring drawn inside. */
  stop: { tabIndex?: 0; "data-scroll-stop"?: "" };
}

/**
 * Lets the keyboard scroll a box that scrolls on its own (WCAG 2.1.1): while its content is
 * larger than the box, Tab reaches it and the arrow keys move it. The box needs a name (a label
 * or its heading). `text` also watches text that changes in place, as in a block of code;
 * `sideways` counts only the width, for a box that grows with its content's height.
 */
export function useScrollStop({
  text = false,
  sideways = false,
}: {
  text?: boolean;
  sideways?: boolean;
} = {}): ScrollStop {
  const [overflows, setOverflows] = useState(false);
  const ref = useCallback(
    (box: HTMLElement | null) => {
      if (box === null || typeof ResizeObserver === "undefined") {
        return undefined;
      }
      const check = () =>
        setOverflows(
          box.scrollWidth > box.clientWidth + 1 ||
            (!sideways && box.scrollHeight > box.clientHeight + 1),
        );
      const resize = new ResizeObserver(check);
      // The box and what it holds now: content that replaces a loading state is watched too.
      const watch = () => {
        resize.disconnect();
        resize.observe(box);
        for (const child of box.children) {
          resize.observe(child);
        }
        check();
      };
      const added =
        typeof MutationObserver === "undefined" ? undefined : new MutationObserver(watch);
      added?.observe(box, { childList: true, characterData: text, subtree: text });
      watch();
      return () => {
        resize.disconnect();
        added?.disconnect();
      };
    },
    [text, sideways],
  );
  return { ref, overflows, stop: overflows ? { tabIndex: 0, "data-scroll-stop": "" } : {} };
}
