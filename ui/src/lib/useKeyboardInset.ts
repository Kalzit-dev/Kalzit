import { type RefObject, useEffect, useRef } from "react";

/**
 * How much of the window's lower edge an on-screen keyboard covers, as `--keyboard-inset` on the
 * element: the browser shrinks only the visual viewport then, so what sticks to the window's edge
 * would stand behind the keys. Zero while the page is zoomed, which shrinks it as well.
 */
export function useKeyboardInset<E extends HTMLElement>(): RefObject<E | null> {
  const ref = useRef<E>(null);
  useEffect(() => {
    const element = ref.current;
    const viewport = window.visualViewport;
    if (element === null || viewport === null || viewport === undefined) {
      return;
    }
    const measure = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      const inset = viewport.scale === 1 ? Math.max(0, Math.round(covered)) : 0;
      element.style.setProperty("--keyboard-inset", `${inset}px`);
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);
  return ref;
}
