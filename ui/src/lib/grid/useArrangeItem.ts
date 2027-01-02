import {
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { PHONE_QUERY } from "../../styles/breakpoints";
import { isComposingKey } from "../ime";
import {
  dragsFrom,
  pastThreshold,
  placeAt,
  swallowClick,
  swallowReleaseClick,
} from "./arrangePointer";
import { clampGrid, clampSize, type GridPos, type GridSize } from "./gridPos";
import { dragCells, freeResizeSize, readSnap, swallowAltRelease } from "./gridSnap";

/** What an item of a grid asks for while it is arranged. */
export interface ArrangeItemActions {
  /** A new position or size; the grid pushes overlapped items down. */
  onGrid: (grid: GridPos, byKeyboard: boolean) => void;
  /**
   * A pointer drag's new target cell, once per cell: the other items make room right away and
   * the answer is where this one would land. `null` puts every item back where it was.
   */
  onPreview?: (target: GridPos | null) => GridPos | undefined;
  /** The drag was dropped: the previewed places stay until the page has them. */
  onDrop?: () => void;
  /** Size of one grid cell in px, for turning a pointer drag into cells. */
  cellSize: () => { width: number; height: number };
  /** The item is the selected one. */
  selected?: boolean;
  /** Makes the item the selected one (a click on it, a drop, Enter on its arrange handle). */
  onSelect?: () => void;
}

export interface ArrangeItem {
  /** What the pointer does with it now. */
  dragging: "move" | "resize" | null;
  /** The stand-in in the cell it will land in, drawn while it is dragged. */
  placeholderRef: RefObject<HTMLDivElement | null>;
  handleRef: RefObject<HTMLButtonElement | null>;
  /** The arrange handle's keys: arrows move, with Shift they resize, Enter selects. */
  onHandleKey: (event: KeyboardEvent<HTMLButtonElement>) => void;
  startDrag: (event: PointerEvent<HTMLElement>, mode: "move" | "resize") => void;
}

/**
 * Moving and resizing one item of a grid by pointer and by keys: a panel of a dashboard and a
 * block of the Start page behave the same because both use this. Without `edit` it does nothing.
 */
export function useArrangeItem(
  cardRef: RefObject<HTMLElement | null>,
  grid: GridPos,
  edit: ArrangeItemActions | undefined,
  minSize?: GridSize | undefined,
): ArrangeItem {
  const handleRef = useRef<HTMLButtonElement>(null);
  const keepHandleFocus = useRef(false);
  // While the pointer drags or resizes: a placeholder shows the cell the panel will land in, and
  // the card keeps its old size with its content hidden (it follows the pointer through a
  // transform when moved, and is hidden whole when resized), so nothing is drawn at a size it
  // will not keep. Both are styled through the CSSOM, without a render per move.
  const [dragging, setDragging] = useState<"move" | "resize" | null>(null);
  const placeholderRef = useRef<HTMLDivElement>(null);
  // Where the dragged panel would land now, as the grid answered for the last target cell.
  const landingRef = useRef<GridPos | null>(null);
  // Ends the press being tracked (its window listeners), without dropping: run before a new
  // press and when the card goes, so no listener outlives the drag.
  const endPress = useRef<(() => void) | null>(null);
  useEffect(() => () => endPress.current?.(), []);
  // The element inside the card that had focus when a drag began: a resized card is hidden until
  // the release and a hidden element loses focus, so it takes focus back once the card shows
  // again. Kept until the dashboard holds the drop (the grid differs from `from`, where the drag
  // began), which may move the card in the document once more; null for a drag that changed
  // nothing.
  const refocusAfterDrag = useRef<{ element: HTMLElement; from: string | null } | null>(null);
  useEffect(() => {
    const pending = refocusAfterDrag.current;
    if (dragging !== null || pending === null) return;
    const active = document.activeElement;
    if (pending.element.isConnected && (active === null || active === document.body)) {
      pending.element.focus({ preventScroll: true });
    }
    const { x, y, w, h } = grid;
    if (pending.from === null || pending.from !== `${x},${y},${w},${h}`) {
      refocusAfterDrag.current = null;
    }
  });

  // A keyboard move can change the panel's place in reading order, and moving a focused element
  // in the document drops its focus; the handle takes it back so arrow keys keep working.
  useEffect(() => {
    if (keepHandleFocus.current && document.activeElement !== handleRef.current) {
      handleRef.current?.focus();
    }
    keepHandleFocus.current = false;
  });

  // A resized card is hidden, so the page carries its cursor (dashboards.css) until the release.
  // An attribute on the root, set once per resize: `html:has(.panel-card--resizing)` restyled the
  // whole page on every node a key added anywhere, such as in a query's editor.
  useLayoutEffect(() => {
    if (dragging !== "resize") {
      return;
    }
    const root = document.documentElement;
    root.toggleAttribute("data-panel-resizing", true);
    return () => root.removeAttribute("data-panel-resizing");
  }, [dragging]);
  // The placeholder starts where the panel is.
  useLayoutEffect(() => {
    if (dragging !== null) {
      placeAt(placeholderRef.current, landingRef.current ?? grid);
    }
  }, [dragging, grid]);
  function onHandleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (edit === undefined) {
      return;
    }
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    // Enter or Space on the arrange handle selects the panel, the keyboard's click on it.
    if ((event.key === "Enter" || event.key === " ") && !isComposingKey(event)) {
      event.preventDefault();
      edit.onSelect?.();
      return;
    }
    const step = delta[event.key];
    if (step === undefined) {
      return;
    }
    event.preventDefault();
    const [dx, dy] = step;
    const { x, y, w, h } = grid;
    keepHandleFocus.current = true;
    edit.onGrid(
      event.shiftKey ? { x, y, w: w + dx, h: h + dy } : { x: x + dx, y: y + dy, w, h },
      true,
    );
  }

  function startDrag(event: PointerEvent<HTMLElement>, mode: "move" | "resize") {
    // Small screens show every panel full width in one column, where dragging across columns
    // would move panels nobody can see move; the arrange button works there.
    const singleColumn =
      typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
    if (edit === undefined || event.button !== 0 || singleColumn) {
      return;
    }
    // The header's buttons (Edit, Duplicate, the menu, the description) are clicked, never
    // dragged; the arrange handle and the header's empty space drag.
    if (!dragsFrom(event.target, event.currentTarget)) {
      return;
    }
    // No text selection while the pointer moves over the header.
    event.preventDefault();
    endPress.current?.();
    const target = event.currentTarget;
    const card = cardRef.current;
    const pointerId = event.pointerId;
    const start = { x: event.clientX, y: event.clientY, grid: { ...grid } };
    const cell = edit.cellSize();
    const key = (g: GridPos) => `${g.x},${g.y},${g.w},${g.h}`;
    let pointer = { x: start.x, y: start.y };
    // Snapping is the person's setting; Alt turns it around while the pointer moves.
    const snap = readSnap();
    let alt = event.altKey;
    let altUsed = alt;
    const startSize = { width: card?.offsetWidth ?? 0, height: card?.offsetHeight ?? 0 };
    let next = start.grid;
    let placed = key(start.grid);
    let frame = 0;
    // A press that does not move past the threshold stays a click: nothing is captured, so the
    // click lands where it was pressed (it selects the panel, or the handle's own click).
    let started = false;
    const begin = () => {
      started = true;
      landingRef.current = null;
      const active = document.activeElement;
      refocusAfterDrag.current =
        active instanceof HTMLElement && card?.contains(active) === true
          ? { element: active, from: null }
          : null;
      try {
        target.setPointerCapture(pointerId);
      } catch {
        // The pointer is already gone (released between the move and this call).
      }
      setDragging(mode);
    };
    // At most once per frame: the card's offset and the placeholder's cell. Nothing renders and
    // the dashboard changes once, on release.
    const follow = () => {
      frame = 0;
      const dxPx = pointer.x - start.x;
      const dyPx = pointer.y - start.y;
      const { dx, dy } = dragCells(dxPx, dyPx, cell, snap, alt);
      const g = start.grid;
      // A resize keeps the panel's corner: the width ends at the last column.
      next =
        mode === "move"
          ? clampGrid({ ...g, x: g.x + dx, y: g.y + dy }, minSize)
          : clampSize({ ...g, w: g.w + dx, h: g.h + dy }, minSize);
      // The translate property, not a custom property: those inherit, and setting one would
      // restyle everything inside the card on every frame.
      if (mode === "move") {
        card?.style.setProperty("translate", `${dxPx}px ${dyPx}px`);
      } else if (snap === alt) {
        // Without snapping the card's edge follows the pointer, the cell it lands in follows
        // after a whole cell.
        const size = freeResizeSize({ ...startSize, cells: g }, dxPx, dyPx, cell, minSize);
        card?.style.setProperty("width", `${size.width}px`);
        card?.style.setProperty("height", `${size.height}px`);
      } else {
        card?.style.removeProperty("width");
        card?.style.removeProperty("height");
      }
      // The grid lays out again only when the target cell changes, not on every move: the other
      // panels make room, and the placeholder shows where this one lands.
      if (key(next) !== placed) {
        placed = key(next);
        const landing = edit.onPreview?.(next) ?? next;
        landingRef.current = landing;
        placeAt(placeholderRef.current, landing);
      }
    };
    const onMove = (move: globalThis.PointerEvent) => {
      if (move.pointerId !== pointerId) {
        return;
      }
      // The button is up, but its release never reached the page (let go outside the window,
      // or taken by a dialog): the press ends here, as a cancel.
      if ((move.buttons & 1) === 0) {
        finish(false, move.altKey);
        return;
      }
      pointer = { x: move.clientX, y: move.clientY };
      alt = move.altKey;
      if (alt) altUsed = true;
      if (!started) {
        if (!pastThreshold(start, pointer)) {
          return;
        }
        begin();
      }
      if (frame === 0) {
        frame = requestAnimationFrame(follow);
      }
    };
    const onUp = (up: globalThis.PointerEvent) => {
      if (up.pointerId === pointerId) {
        finish(up.type === "pointerup", up.altKey);
      }
    };
    // Escape during a drag puts every panel back; it ends nothing else (edit mode, a drawer).
    const onKey = (press: globalThis.KeyboardEvent) => {
      if (started && press.key === "Escape" && !isComposingKey(press)) {
        press.preventDefault();
        press.stopImmediatePropagation();
        finish(false, press.altKey);
        // The button is still down: its release would click the card and select the panel.
        swallowReleaseClick(pointerId);
      }
    };
    /** Ends the press: a drop where the pointer is (`drop`), else back where it started. */
    const finish = (drop: boolean, altHeld = false) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("blur", cancel);
      if (endPress.current === cancel) {
        endPress.current = null;
      }
      if (!started) {
        return;
      }
      cancelAnimationFrame(frame);
      // Only while Alt is still down: its release is coming, and nothing else's.
      if (altUsed && altHeld) swallowAltRelease();
      if (drop) {
        follow();
      } else {
        next = start.grid;
      }
      swallowClick();
      setDragging(null);
      // A dropped panel is the selected one. Selected here, with the drop, not by the click the
      // browser sends after the release: that click came while the drop's transition was still
      // pending, so React drew the whole dashboard for it at once (one long task per drop,
      // 52 to 68 ms at 4x CPU throttling). A drag cancelled with Escape or dropped back where it
      // started changes nothing, the selection included: selecting would dock the sheet and
      // narrow the grid.
      const select = edit.selected ? undefined : edit.onSelect;
      const landing = landingRef.current ?? next;
      landingRef.current = null;
      // Back where it started, or dropped where it lands on its own cell again: the drop changes
      // nothing, so the other panels go back to their places too (a section with old gaps is
      // compacted only by a change that is kept).
      if (key(next) === key(start.grid) || key(landing) === key(start.grid)) {
        if (refocusAfterDrag.current !== null) refocusAfterDrag.current.from = null;
        edit.onPreview?.(null);
        card?.style.removeProperty("translate");
        card?.style.removeProperty("width");
        card?.style.removeProperty("height");
        return;
      }
      // The card stands in its new cell in this frame (the drop's offset goes with it) and the
      // other panels already stand where the drop puts them; the dashboard follows as a
      // transition, in slices that leave the main thread free, so it makes no long task.
      if (refocusAfterDrag.current !== null) refocusAfterDrag.current.from = key(start.grid);
      placeAt(card, landing);
      card?.style.removeProperty("translate");
      card?.style.removeProperty("width");
      card?.style.removeProperty("height");
      edit.onDrop?.();
      startTransition(() => {
        edit.onGrid(next, false);
        select?.();
      });
    };
    const cancel = () => finish(false);
    endPress.current = cancel;
    // On the window: before the threshold nothing is captured and the pointer may leave the
    // header; after it the captured events still pass through the window.
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey, { capture: true });
    // The window loses focus (Alt+Tab, another window on top): its release may never come, so
    // the drag ends here as a cancel and every panel goes back.
    window.addEventListener("blur", cancel);
  }
  return { dragging, placeholderRef, handleRef, onHandleKey, startDrag };
}
