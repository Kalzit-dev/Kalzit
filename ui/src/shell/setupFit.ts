import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { sizeObserver } from "../lib/quietResizeObserver";

/** What decides whether the sidebar's first-steps card fits beside a complete navigation. */
export interface SetupFitMeasure {
  /**
   * The height the navigation's content needs, padding included (`navContentHeight`): not its
   * `scrollHeight`, which is never below the box the flex column gives it.
   */
  navContent: number;
  /** The navigation's visible height (`clientHeight`). */
  navVisible: number;
  /** The card's height now, in the form it has now. */
  cardNow: number;
  /** The card's height when it was last shown in full; 0 before it was ever measured. */
  cardFull: number;
}

/**
 * Whether the card has to give way: true when the navigation does not fit beside the full card.
 * Shown in full, that is a navigation that scrolls; folded to one line, the navigation would get
 * the card's full height back, so it unfolds again only once the navigation fits beside the
 * full card. Both sides use the same sum, so the card never flips back and forth.
 */
export function setupGivesWay(measure: SetupFitMeasure, short: boolean): boolean {
  const { navContent, navVisible, cardNow, cardFull } = measure;
  if (!short) {
    return navContent > navVisible;
  }
  // Not measured in full yet: stay folded rather than guess.
  if (cardFull <= 0) {
    return true;
  }
  return navContent > navVisible - (cardFull - cardNow);
}

/**
 * The height the navigation's content needs: from the top of its content box to the lower margin
 * edge of its lowest child, plus its padding. It does not depend on the height the sidebar's flex
 * column gives the navigation (a `scrollHeight` never falls below that), so a folded card can see
 * that the navigation would fit beside the full card again.
 */
export function navContentHeight(nav: HTMLElement): number {
  const style = getComputedStyle(nav);
  const px = (value: string) => Number.parseFloat(value) || 0;
  const top = nav.getBoundingClientRect().top + px(style.borderTopWidth) - nav.scrollTop;
  let bottom = 0;
  for (const child of Array.from(nav.children)) {
    const childStyle = getComputedStyle(child);
    // A flyout or a hidden part takes no room in the column.
    if (childStyle.position === "absolute" || childStyle.position === "fixed") continue;
    const box = child.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) continue;
    bottom = Math.max(bottom, box.bottom + px(childStyle.marginBottom) - top);
  }
  return bottom + px(style.paddingBottom);
}

/**
 * Folds the sidebar's first-steps card to one line while the navigation beside it runs short of
 * height, so the navigation stays complete (no fixed breakpoint: it measures the real space, on
 * every change of the sidebar's height or the navigation's content, such as an opened group).
 */
export function useSetupGivesWay(
  navRef: RefObject<HTMLElement | null> | undefined,
  cardRef: RefObject<HTMLElement | null>,
  enabled: boolean,
): boolean {
  const [short, setShort] = useState(false);
  const shortRef = useRef(false);
  const fullRef = useRef(0);

  useLayoutEffect(() => {
    const nav = navRef?.current;
    if (!enabled || nav === null || nav === undefined) {
      shortRef.current = false;
      setShort(false);
      return;
    }
    const check = () => {
      const card = cardRef.current;
      if (card === null) {
        return;
      }
      if (!shortRef.current) {
        fullRef.current = card.offsetHeight;
      }
      const next = setupGivesWay(
        {
          navContent: navContentHeight(nav),
          navVisible: nav.clientHeight,
          cardNow: card.offsetHeight,
          cardFull: fullRef.current,
        },
        shortRef.current,
      );
      if (next !== shortRef.current) {
        shortRef.current = next;
        setShort(next);
      }
    };
    check();
    const resize = typeof ResizeObserver === "undefined" ? undefined : sizeObserver(check);
    const watch = () => {
      if (resize === undefined) return;
      resize.disconnect();
      resize.observe(nav);
      for (const child of Array.from(nav.children)) resize.observe(child);
    };
    watch();
    // An entry that appears or goes (an opened group, a new pin) changes the content's height.
    const mutations =
      typeof MutationObserver === "undefined"
        ? undefined
        : new MutationObserver(() => {
            watch();
            check();
          });
    mutations?.observe(nav, { childList: true, subtree: true });
    window.addEventListener("resize", check);
    return () => {
      resize?.disconnect();
      mutations?.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [navRef, cardRef, enabled]);

  return enabled && short;
}
