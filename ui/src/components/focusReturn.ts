/** Where the focus was when something opened over the page, and the boxes it sat in. */
export interface FocusOrigin {
  element: HTMLElement | null;
  /** From the inside out, read while the element was on the page. */
  around: readonly HTMLElement[];
}

/** Parts of a page a heading names: the place a person was working in. */
const AREAS =
  'section, article, form, aside, main, [role="region"], [role="dialog"], [role="alertdialog"]';
const HEADINGS = "h1, h2, h3, h4, h5, h6";
/** How long the answer to what a dialog did may still take the focused element away. */
const ANSWER_MS = 5000;

// The origin of something that closed in the commit still running: a dialog that opens in the
// same commit (a question answered, then its result) takes it over when its own opener is gone.
let closing: FocusOrigin | null = null;

/** Whether the focus is nowhere: on the page as a whole, where Tab starts at the top again. */
function lost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body;
}

/** `element` as the place to return to. */
export function originAt(element: HTMLElement): FocusOrigin {
  const around: HTMLElement[] = [];
  for (let up = element.parentElement; up !== null && up !== document.body; up = up.parentElement) {
    around.push(up);
  }
  return { element, around };
}

/** Where the focus is now; read before a dialog takes it. */
export function focusOrigin(): FocusOrigin {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) {
    return originAt(active);
  }
  return closing ?? { element: null, around: [] };
}

/** Focuses an element that takes focus only from code; it keeps nothing of it afterwards. */
function land(element: HTMLElement): boolean {
  const own = element.hasAttribute("tabindex");
  if (!own) {
    element.tabIndex = -1;
  }
  // The page stays where it is: the person did not ask to go anywhere.
  element.focus({ preventScroll: true });
  const landed = document.activeElement === element;
  if (!own) {
    if (landed) {
      element.addEventListener("blur", () => element.removeAttribute("tabindex"), { once: true });
    } else {
      element.removeAttribute("tabindex");
    }
  }
  return landed;
}

/**
 * The opener is gone (a deleted row, a button that no longer applies): the heading of the nearest
 * area it sat in that is still there, else the page's own heading, else the main region. Gives
 * the element that took the focus.
 */
function landNearby(origin: FocusOrigin): HTMLElement | null {
  for (const box of origin.around) {
    if (box.isConnected && box.matches(AREAS) && box.localName !== "main") {
      const heading = box.querySelector<HTMLElement>(HEADINGS);
      if (heading !== null && land(heading)) {
        return heading;
      }
    }
  }
  const main = document.querySelector<HTMLElement>("main");
  const heading = main?.querySelector<HTMLElement>("h1") ?? null;
  if (heading !== null && land(heading)) {
    return heading;
  }
  return main !== null && land(main) ? main : null;
}

/**
 * `element` has the focus, but the answer to what was done is still on its way: the list comes
 * back without its row, the button turns unavailable, or the next page takes this one's place,
 * and the focus would fall to the page. Watches until the focus moves on, a key is pressed on the
 * element (what it does then is no answer to the dialog), or the answer is long overdue.
 */
function keepWhileAnswerArrives(origin: FocusOrigin, element: HTMLElement): void {
  const usable = () => element.isConnected && !element.matches(":disabled");
  const observer = new MutationObserver(() => {
    if (usable()) {
      return;
    }
    stop();
    if (lost() || document.activeElement === element) {
      settle(origin, landNearby(origin));
    }
  });
  const moved = (event: Event) => {
    if (event.type === "pointerdown" || event.target !== element) {
      stop();
    }
  };
  const pressed = (event: KeyboardEvent) => {
    if (event.target === element) {
      stop();
    }
  };
  const overdue = setTimeout(() => stop(), ANSWER_MS);
  const stop = () => {
    clearTimeout(overdue);
    observer.disconnect();
    document.removeEventListener("keydown", pressed, true);
    document.removeEventListener("focusin", moved, true);
    document.removeEventListener("pointerdown", moved, true);
  };
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["disabled"],
  });
  document.addEventListener("focusin", moved, true);
  document.addEventListener("pointerdown", moved, true);
  document.addEventListener("keydown", pressed, true);
}

function settle(origin: FocusOrigin, element: HTMLElement | null): void {
  if (element !== null && document.activeElement === element) {
    keepWhileAnswerArrives(origin, element);
  }
}

/**
 * Gives the focus back when a dialog, drawer or popover closes: to the element that opened it,
 * and when that is gone or unavailable to the heading of the area it was in, so a keyboard or
 * screen reader user goes on where they were instead of at the top of the page. `options` as
 * for `focus()`.
 */
export function returnFocus(origin: FocusOrigin, options?: FocusOptions): void {
  const { element } = origin;
  if (element?.isConnected === true) {
    element.focus(options);
  }
  // React may still be writing the same change to the page: the row is removed, or the button
  // that was busy answers again. Only after it does it show whether the focus held.
  closing = origin;
  queueMicrotask(() => {
    if (closing === origin) {
      closing = null;
    }
    if (lost() && element?.isConnected === true) {
      element.focus(options);
    }
    settle(origin, lost() ? landNearby(origin) : element);
  });
}

/**
 * For a menu or popover that can close by itself (a resize, a scroll, a click outside): while it
 * is open, `box` belongs to `opener`. Gives back what to run when it closes: a focus that would
 * leave with it goes back to the opener, without scrolling the page there. A focus that moved on
 * stays, and so does the one a click outside sets right after.
 */
export function returnWhenClosed(box: HTMLElement | null, opener: HTMLElement): () => void {
  const origin = originAt(opener);
  return () => {
    if (lost() || box?.contains(document.activeElement) === true) {
      returnFocus(origin, { preventScroll: true });
    }
  };
}

/**
 * As the `ref` of a button that leaves with what it did (the retry of a part that then loads): the
 * focus it had goes to the heading of the area it was in. A focus elsewhere stays there.
 */
export function returnWhenRemoved(button: HTMLElement | null): (() => void) | undefined {
  if (button === null) {
    return undefined;
  }
  // Runs before the browser takes the button out, so it still knows what stood around it.
  return () => {
    if (document.activeElement === button) {
      returnFocus(originAt(button), { preventScroll: true });
    }
  };
}

/**
 * As `returnWhenRemoved`, for a button with a better place to go on than the heading around it:
 * `next` finds it once the button is gone. Without one, the heading it is.
 */
export function returnWhenRemovedTo(
  next: () => HTMLElement | null,
): (button: HTMLElement | null) => (() => void) | undefined {
  return (button) => {
    if (button === null) {
      return undefined;
    }
    return () => {
      if (document.activeElement !== button) {
        return;
      }
      const origin = originAt(button);
      // After the change is on the page: what replaces the button is there only then.
      queueMicrotask(() => {
        if (button.isConnected || !lost()) {
          return;
        }
        const place = next();
        if (place === null || !land(place)) {
          returnFocus(origin, { preventScroll: true });
        }
      });
    };
  };
}

/** Whether the browser lets `element` keep the focus: enabled, shown and not in an inert part. */
function canHoldFocus(element: HTMLElement): boolean {
  return (
    !element.matches(":disabled") &&
    element.closest("[hidden], [inert]") === null &&
    getComputedStyle(element).visibility !== "hidden"
  );
}

/**
 * Keeps the focus in an open dialog or drawer whose content changes: the control that had it is
 * gone (a step done, its answer shown instead), unavailable or hidden (a row of tabs that became
 * a select on a phone), so the box itself takes it, and Tab goes on inside. Gives back how to
 * stop.
 */
export function keepFocusInside(box: HTMLElement): () => void {
  const inside = (element: Element | null): element is HTMLElement =>
    element instanceof HTMLElement && element !== box && box.contains(element);
  let last = inside(document.activeElement) ? document.activeElement : null;
  const onFocus = (event: FocusEvent) => {
    last = event.target instanceof HTMLElement && event.target !== box ? event.target : null;
  };
  const observer = new MutationObserver(() => {
    if (last === null || (box.contains(last) && canHoldFocus(last))) {
      return;
    }
    // A control that cannot keep it holds the focus until the browser draws again, then loses it.
    if (lost() || document.activeElement === last) {
      box.focus({ preventScroll: true });
    }
  });
  box.addEventListener("focusin", onFocus);
  observer.observe(box, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["disabled", "hidden", "inert"],
  });
  return () => {
    observer.disconnect();
    box.removeEventListener("focusin", onFocus);
  };
}
