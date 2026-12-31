import { useLayoutEffect, useRef, useState } from "react";

/**
 * The elements being watched, each with the check that measures it anew. One list for all of
 * them: a long table has a cut text in every row, and one observer and one font listener serve
 * them all.
 */
const checks = new Map<Element, () => void>();
let observer: ResizeObserver | undefined;
let watchedFonts: FontFaceSet | undefined;

/**
 * A web font that arrives after the first paint changes how wide a text is without changing
 * its element's box, so no resize is reported: every text is measured again once fonts loaded.
 */
function watchFonts() {
  const fonts = typeof document === "undefined" ? undefined : document.fonts;
  if (fonts === undefined || fonts === watchedFonts) {
    return;
  }
  watchedFonts = fonts;
  fonts.addEventListener("loadingdone", () => {
    for (const check of [...checks.values()]) {
      check();
    }
  });
}

/**
 * Calls `check` when the element's size or the loaded fonts change, until it is let go; true when
 * the first look is the observer's: it reports a new element once, after the browser laid out the
 * page. Read here instead, while a page is built, each text would lay it out anew.
 *
 * An element watched already only gets its new check: observed anew, the browser would report it
 * once more, and in the middle of another observer's callback (a chart taking its new size renders
 * there) it could not any more, which it calls a "ResizeObserver loop".
 */
function watch(element: Element, check: () => void): boolean {
  const watched = checks.has(element);
  checks.set(element, check);
  if (watched) {
    return false;
  }
  watchFonts();
  if (typeof ResizeObserver !== "undefined") {
    observer ??= new ResizeObserver((entries) => {
      for (const entry of entries) {
        checks.get(entry.target)?.();
      }
    });
    observer.observe(element);
    return true;
  }
  return false;
}

function letGo(element: Element | null) {
  if (element !== null) {
    checks.delete(element);
    observer?.unobserve(element);
  }
}

/**
 * The `title` of a text that may end in an ellipsis: the whole text while the element cuts it,
 * none while it fits (a tooltip that repeats what is on screen is noise). Measured on the
 * element, not guessed from the text's length, so it follows the width, the font and the
 * language. The ref goes on the element that carries `text-overflow: ellipsis`, or with
 * `{ lines: true }` on one clamped to a few lines (`line-clamp`), which is cut when its text
 * needs more height than it has.
 */
export function useEllipsisTitle<T extends HTMLElement>(
  text: string,
  options: { lines?: boolean } = {},
) {
  const lines = options.lines === true;
  const ref = useRef<T>(null);
  const watched = useRef<T | null>(null);
  const [cut, setCut] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new text is measured anew
  useLayoutEffect(() => {
    const element = ref.current;
    if (watched.current !== element) {
      letGo(watched.current);
      watched.current = element;
    }
    if (element === null) {
      return;
    }
    const check = () =>
      setCut(
        lines
          ? element.scrollHeight > element.clientHeight + 1
          : element.scrollWidth > element.clientWidth + 1,
      );
    if (!watch(element, check)) {
      check();
    }
  }, [text, lines]);
  useLayoutEffect(
    () => () => {
      letGo(watched.current);
      watched.current = null;
    },
    [],
  );
  return { ref, title: cut ? text : undefined };
}
