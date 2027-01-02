import type { GridPos } from "./gridPos";

/**
 * What a press or click on an item of a grid means while it is arranged: a panel of a dashboard,
 * a block of the Start page.
 */

/** The button an item is arranged with, by keys and by dragging. */
const ARRANGE_HANDLE = ".panel-card__handle, .start-block__handle";

/**
 * Surfaces that take focus only for the keyboard (a chart's readout, a table that scrolls): a
 * click on them is a click on the panel's content, not on a control.
 */
const FOCUS_ONLY = ":not(.ts__plot):not(.readout):not(.vt)";

/** What a click must not select the panel through: its own controls and labels. */
export const OWN_CONTROLS =
  "button, a, input, select, textarea, label, summary, [contenteditable], " +
  '[role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], ' +
  `[role="switch"], [role="slider"], [role="option"], [tabindex]:not([tabindex="-1"])${FOCUS_ONLY}`;

/** How far (in px) a press moves before it is a drag rather than a click. */
export const DRAG_THRESHOLD = 4;

/** Whether the pointer moved far enough from where it was pressed to start a drag. */
export function pastThreshold(
  start: { x: number; y: number },
  now: { x: number; y: number },
): boolean {
  return Math.hypot(now.x - start.x, now.y - start.y) >= DRAG_THRESHOLD;
}

/**
 * Whether a click on `target` in the card `card` selects the panel while editing: anywhere on it
 * (its chart and table included) except on a control inside it, which does its own thing.
 */
export function selectsOnClick(target: EventTarget | null, card: Element): boolean {
  if (!(target instanceof Element) || !card.contains(target)) {
    return false;
  }
  const control = target.closest(OWN_CONTROLS);
  return control === null || !card.contains(control);
}

/**
 * Whether a press on `target` inside the drag area `area` may start a drag: the area itself,
 * its plain text, and the arrange handle do; any other control in it (Edit, Duplicate, the
 * menu, the description) is pressed and clicked as a control.
 */
export function dragsFrom(target: EventTarget | null, area: Element): boolean {
  if (!(target instanceof Element) || !area.contains(target)) {
    return false;
  }
  if (target.closest(ARRANGE_HANDLE) !== null) {
    return true;
  }
  const control = target.closest(OWN_CONTROLS);
  return control === null || !area.contains(control);
}

/**
 * Takes the click the browser sends right after a drag's release (on the card or the handle,
 * where the press began): a drag is not a click. The click comes in the same task as the
 * release, so the listener goes again at the next one if no click came.
 */
export function swallowClick() {
  const swallow = (click: MouseEvent) => {
    click.stopPropagation();
    click.preventDefault();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}

/**
 * Swallows the click that the release of `pointerId` makes, for a drag that ended before its
 * release (Escape): the cancel changes nothing, so the release must not select the panel either.
 * A new press or a cancelled pointer ends the wait, so no later click is swallowed.
 */
export function swallowReleaseClick(pointerId: number) {
  const stop = () => {
    window.removeEventListener("pointerup", onRelease, { capture: true });
    window.removeEventListener("pointercancel", stop, { capture: true });
    window.removeEventListener("pointerdown", stop, { capture: true });
  };
  const onRelease = (up: globalThis.PointerEvent) => {
    if (up.pointerId !== pointerId) {
      return;
    }
    stop();
    swallowClick();
  };
  window.addEventListener("pointerup", onRelease, { capture: true });
  window.addEventListener("pointercancel", stop, { capture: true });
  window.addEventListener("pointerdown", stop, { capture: true });
}

/** Puts the drag placeholder into a grid cell. */
export function placeAt(element: HTMLElement | null, grid: GridPos) {
  if (element === null) {
    return;
  }
  element.style.setProperty("--col", String(grid.x + 1));
  element.style.setProperty("--row", String(grid.y + 1));
  element.style.setProperty("--w", String(grid.w));
  element.style.setProperty("--h", String(grid.h));
}
