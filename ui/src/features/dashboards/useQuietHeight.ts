import { type RefObject, useLayoutEffect, useState } from "react";
import { quietResizeObserver } from "../../lib/quietResizeObserver";

/**
 * The height in whole px of a box that may grow with its content, 0 until it has one. Unlike
 * `useElementSize` it renders nothing inside the browser's size report: on a phone the panel
 * editor's column is as high as its queries, so a render in the report of its height, with the
 * query editor or an answer that waited, changed that very height again ("ResizeObserver loop").
 */
export function useQuietHeight(ref: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const take = (next: number) => {
      // Hidden, a box has no height; the last one stays.
      if (next > 0) setHeight(Math.floor(next));
    };
    take(element.getBoundingClientRect().height);
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const sizes = quietResizeObserver((entries) => {
      for (const entry of entries) take(entry.contentRect.height);
    });
    sizes.observe(element);
    return () => sizes.stop();
  }, [ref]);
  return height;
}
