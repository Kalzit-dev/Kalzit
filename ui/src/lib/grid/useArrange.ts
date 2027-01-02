import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  arrange,
  type DragPreview,
  keyboardTarget,
  landing,
  layoutKey,
  type Placed,
  previewFor,
} from "./gridEngine";
import { GRID_COLUMNS, type GridPos } from "./gridPos";

/** Fallback cell height in px when the grid cannot be measured (no layout in tests). */
const FALLBACK_ROW_HEIGHT = 32;

/** What an item asks the layout engine of its grid while it is arranged. */
export interface ArrangeActions {
  /** A drag's target cell (`null`: back to the layout before the drag); answers the landing. */
  preview: (id: string, target: GridPos | null) => GridPos | undefined;
  drop: (id: string) => void;
  /** The target an arrange key really asks for (see `keyboardTarget`). */
  keyboard: (id: string, target: GridPos) => GridPos;
  landing: (id: string, target: GridPos) => GridPos;
}

/**
 * Arranging the items of one grid: while one is dragged the others make room live, drawn at
 * `places` (`null`: where they are stored), and glide there. `startClass` is the class that holds
 * a card where it stood, without a transition.
 */
export function useArrange(
  ref: RefObject<HTMLElement | null>,
  stored: readonly Placed[],
  editing: boolean,
  startClass: string,
): {
  places: ReadonlyMap<string, GridPos> | null;
  actions: ArrangeActions;
  cellSize: () => { width: number; height: number };
} {
  const cellSize = useCallback(() => {
    const grid = ref.current;
    if (grid === null) {
      return { width: 40, height: FALLBACK_ROW_HEIGHT };
    }
    const style = getComputedStyle(grid);
    const gap = Number.parseFloat(style.columnGap) || 0;
    // The first length of it: a row may also be written as "minmax(32px, auto)".
    const rowHeight = Number(/[\d.]+/.exec(style.gridAutoRows)?.[0]) || FALLBACK_ROW_HEIGHT;
    // A grid without a width (not laid out) keeps the fallback, so a drag never divides by zero.
    return {
      width: grid.clientWidth > 0 ? (grid.clientWidth + gap) / GRID_COLUMNS : 40,
      height: rowHeight + (Number.parseFloat(style.rowGap) || 0),
    };
  }, []);
  // The items as stored, for the handlers below (they run after this render; only while editing).
  const storedRef = useRef(stored);
  useLayoutEffect(() => {
    if (editing) storedRef.current = stored;
  });
  // While a panel is dragged or resized by the pointer: its target cell and the layout it started
  // from. The other panels are drawn where the engine puts them for that target, the dragged one
  // stays where it started (it follows the pointer through a transform). After the drop the
  // previewed places stay until the dashboard has them (`settling`).
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const previewRef = useRef<DragPreview | null>(null);
  const arranged = preview === null ? null : arrange(preview.base, preview.id, preview.target);
  // Settled: the dashboard has the dropped layout (or the drop changed nothing).
  const settled =
    preview?.settling === true &&
    (layoutKey(stored) !== preview.baseKey || layoutKey(arranged ?? []) === preview.baseKey);
  useEffect(() => {
    if ((settled || !editing) && previewRef.current !== null) {
      previewRef.current = null;
      setPreview(null);
    }
  });
  const places =
    preview === null || arranged === null || settled
      ? null
      : new Map(
          arranged
            .filter((item) => item.id !== preview.id || preview.settling)
            .map((item) => [item.id, item.grid]),
        );
  const actions = useMemo<ArrangeActions>(() => {
    const showPreview = (next: DragPreview | null) => {
      previewRef.current = next;
      setPreview(next);
    };
    return {
      preview: (id, target) => {
        const next = previewFor(previewRef.current, storedRef.current, id, target);
        if (next.preview !== previewRef.current) showPreview(next.preview);
        return next.landing;
      },
      drop: (id) => {
        const current = previewRef.current;
        if (current !== null && current.id === id) {
          showPreview({ ...current, settling: true });
        }
      },
      keyboard: (id, target) => keyboardTarget(storedRef.current, id, target),
      landing: (id, target) => landing(storedRef.current, id, target),
    };
  }, []);
  const shown = places === null ? stored : stored.map((p) => ({ ...p, grid: places.get(p.id) ?? p.grid }));
  useReflowMotion(ref, shown, editing, preview?.id ?? null, startClass);
  return { places, actions, cellSize };
}

/**
 * Where item `id` goes when the person asks for `asked`, and where it lands. An arrange key goes
 * where a drag to the same cell would put the item; one that leaves it where it is (Down with
 * nothing below, Left in the first column) changes nothing, the rest of the grid included.
 */
export function askedPlace(
  actions: ArrangeActions,
  id: string,
  current: GridPos,
  asked: GridPos,
  byKeyboard: boolean,
): { grid: GridPos; lands: GridPos; changes: boolean } {
  const grid = byKeyboard ? actions.keyboard(id, asked) : asked;
  const lands = byKeyboard ? actions.landing(id, grid) : grid;
  const stays =
    lands.x === current.x &&
    lands.y === current.y &&
    lands.w === current.w &&
    lands.h === current.h;
  return { grid, lands, changes: !(byKeyboard && stays) };
}

/**
 * Panels whose cell changed glide there from where they stood (a short transform; none when the
 * person asks for less motion, where the duration token is zero). Only while editing, and never
 * the panel being dragged: it follows the pointer, and stands in its cell when dropped.
 */
function useReflowMotion(
  ref: RefObject<HTMLElement | null>,
  shown: readonly Placed[],
  active: boolean,
  dragged: string | null,
  startClass: string,
) {
  const last = useRef(new Map<string, { cell: string; left: number; top: number }>());
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!active || grid === null) {
      last.current.clear();
      return;
    }
    const cells = new Map(
      shown.map((p) => [p.id, `${p.grid.x},${p.grid.y},${p.grid.w},${p.grid.h}`]),
    );
    const cards = Array.from(grid.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && idOf(child) !== undefined,
    );
    const next = new Map<string, { cell: string; left: number; top: number }>();
    const moves: { card: HTMLElement; dx: number; dy: number }[] = [];
    for (const card of cards) {
      const id = idOf(card) as string;
      const cell = cells.get(id);
      if (cell === undefined) {
        continue;
      }
      // Offsets ignore transforms, so a card still gliding is measured at its cell.
      const place = { cell, left: card.offsetLeft, top: card.offsetTop };
      next.set(id, place);
      const before = last.current.get(id);
      if (before === undefined || before.cell === cell || id === dragged) {
        continue;
      }
      // Where it is seen now: its old cell plus what is left of a glide still running.
      const [gx, gy] = gliding.has(card) ? translateOf(getComputedStyle(card).translate) : [0, 0];
      const dx = before.left - place.left + gx;
      const dy = before.top - place.top + gy;
      if (dx !== 0 || dy !== 0) {
        moves.push({ card, dx, dy });
      }
    }
    last.current = next;
    if (moves.length === 0 || reducedMotion()) {
      return;
    }
    // Each card jumps back to where it was seen, without a transition, then glides into its
    // cell (the transition of the arranged grid); one forced layout for all of them.
    for (const { card, dx, dy } of moves) {
      card.classList.add(startClass);
      card.style.translate = `${dx}px ${dy}px`;
    }
    void grid.offsetWidth;
    for (const { card } of moves) {
      card.classList.remove(startClass);
      card.style.removeProperty("translate");
      gliding.add(card);
      card.addEventListener("transitionend", () => gliding.delete(card), { once: true });
    }
  });
}

/** The item a cell of a grid shows: a panel of a dashboard, or a block. */
const idOf = (card: HTMLElement) => card.dataset.panelId ?? card.dataset.blockId;

/** Cards gliding into a new cell. */
const gliding = new WeakSet<HTMLElement>();

/** The x and y of a computed `translate` ("12px 30px", "12px" or "none"). */
function translateOf(value: string): [number, number] {
  const [x = "0", y = "0"] = value === "none" ? [] : value.split(" ");
  return [Number.parseFloat(x) || 0, Number.parseFloat(y) || 0];
}

function reducedMotion() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
