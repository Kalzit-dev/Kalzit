import type {
  StartBlock,
  StartBlockType,
  StartDocument,
  StartGrid,
  StartLimits,
} from "../../../api/generated/shapes";
import { arrange, compact, type Placed } from "../../../lib/grid/gridEngine";
import { GRID_COLUMNS, type GridSize, overlaps } from "../../../lib/grid/gridPos";
import { phoneOrder } from "../../../lib/grid/readingOrder";

/**
 * A view while it is customised (board Start089, "Anpassen"). Every block of the stored view is in
 * it, also those this version does not draw or that are no longer available: they keep their place,
 * and saving sends them back. Nothing moves before the person changes something.
 */
export interface Draft {
  readonly blocks: readonly StartBlock[];
  /** As stored: block ids from top to bottom on a phone. */
  readonly narrowOrder: readonly string[];
}

/** What the server says about kinds of blocks and how many fit (`GET /start`). */
export interface Rules {
  readonly types: readonly StartBlockType[];
  readonly limits: StartLimits;
}

export type Change =
  /** A new place or size, as a drag, a key or the menu asks for it. */
  | { kind: "arrange"; id: string; grid: StartGrid }
  /** To the top left corner. */
  | { kind: "toStart"; id: string }
  | { kind: "defaultSize"; id: string }
  /** `id` is new to the view; `last`: also the last one on a phone, whatever its place. */
  | { kind: "add"; id: string; type: string; settings?: Record<string, unknown>; last?: boolean }
  | { kind: "duplicate"; id: string; copy: string }
  | { kind: "remove"; id: string }
  /** `typing`: joins the change before it when that was the same, so undo takes back a text. */
  | { kind: "settings"; id: string; settings: Record<string, unknown>; typing?: boolean }
  /** One place up or down in the column of a phone. */
  | { kind: "step"; id: string; by: -1 | 1 };

/** Why a kind of block cannot be added (again). */
export type NoRoom = "once" | "full" | "queriesFull" | "notYours";

export const draftOf = (doc: StartDocument): Draft => ({
  blocks: doc.blocks,
  narrowOrder: doc.narrowOrder,
});

const typeOf = (rules: Rules, type: string) => rules.types.find((one) => one.type === type);

/**
 * The smallest size of a block. Of a kind the person may not use, or that this version does not
 * know, the page is not told one: it can grow and move, but not shrink below what it has.
 */
export function minSizeOf(rules: Rules, block: Pick<StartBlock, "type" | "grid">): GridSize {
  const type = typeOf(rules, block.type);
  return type === undefined ? { w: block.grid.w, h: block.grid.h } : { w: type.minW, h: type.minH };
}

/** The blocks as the layout engine and the grid take them. */
export function placed(draft: Draft, rules: Rules): (StartBlock & Placed)[] {
  return draft.blocks.map((block) => ({ ...block, minSize: minSizeOf(rules, block) }));
}

/** Only blocks the server may hold: without what the page added for the engine. */
function unplaced(blocks: readonly (StartBlock & Placed)[]): StartBlock[] {
  return blocks.map(({ minSize: _, ...block }) => block);
}

/** Why one more block of `type` does not go into the view; undefined when it does. */
export function noRoom(draft: Draft, rules: Rules, type: string): NoRoom | undefined {
  const known = typeOf(rules, type);
  if (known === undefined) {
    return "notYours";
  }
  if (!known.multiple && draft.blocks.some((block) => block.type === type)) {
    return "once";
  }
  if (draft.blocks.length >= rules.limits.blocks) {
    return "full";
  }
  const queries = new Set<string>(rules.types.filter((one) => one.queries).map((one) => one.type));
  const asking = draft.blocks.filter((block) => queries.has(block.type)).length;
  return known.queries && asking >= rules.limits.queryBlocks ? "queriesFull" : undefined;
}

/** The first free place for a size, from the top and then from the left. */
export function freePlace(blocks: readonly Pick<StartBlock, "grid">[], size: GridSize): StartGrid {
  const w = Math.min(size.w, GRID_COLUMNS);
  const bottom = blocks.reduce((most, { grid }) => Math.max(most, grid.y + grid.h), 0);
  for (let y = 0; y < bottom; y++) {
    for (let x = 0; x + w <= GRID_COLUMNS; x++) {
      const grid = { x, y, w, h: size.h };
      if (!blocks.some((block) => overlaps(block.grid, grid))) {
        return grid;
      }
    }
  }
  return { x: 0, y: bottom, w, h: size.h };
}

function put(draft: Draft, rules: Rules, id: string, grid: StartGrid): Draft {
  return { ...draft, blocks: unplaced(arrange(placed(draft, rules), id, grid)) };
}

function withNew(
  draft: Draft,
  block: Omit<StartBlock, "grid">,
  size: GridSize,
  last: boolean,
): Draft {
  const order = last ? phoneOrder(draft.blocks, draft.narrowOrder).map((one) => one.id) : [];
  return {
    blocks: [...draft.blocks, { ...block, grid: freePlace(draft.blocks, size) }],
    narrowOrder: last ? [...order, block.id] : draft.narrowOrder,
  };
}

/** The view after a change; the same object when the change is not possible or changes nothing. */
export function changed(draft: Draft, rules: Rules, change: Change): Draft {
  if (change.kind === "add") {
    const type = typeOf(rules, change.type);
    if (type === undefined || noRoom(draft, rules, change.type) !== undefined) {
      return draft;
    }
    const block = {
      id: change.id,
      type: change.type,
      available: true,
      settings: change.settings ?? {},
    };
    return withNew(draft, block, type, change.last === true);
  }
  const block = draft.blocks.find((one) => one.id === change.id);
  if (block === undefined) {
    return draft;
  }
  switch (change.kind) {
    case "arrange":
      return settled(draft, put(draft, rules, block.id, change.grid));
    case "toStart":
      return settled(draft, put(draft, rules, block.id, { ...block.grid, x: 0, y: 0 }));
    case "defaultSize": {
      const type = typeOf(rules, block.type);
      return type === undefined
        ? draft
        : settled(draft, put(draft, rules, block.id, { ...block.grid, w: type.w, h: type.h }));
    }
    case "duplicate":
      // What an unavailable block holds is not known here, so there is nothing to copy.
      return !block.available || noRoom(draft, rules, block.type) !== undefined
        ? draft
        : withNew(draft, { ...block, id: change.copy }, block.grid, false);
    case "remove":
      return {
        blocks: compact(draft.blocks.filter((one) => one !== block)),
        narrowOrder: draft.narrowOrder.filter((id) => id !== block.id),
      };
    case "settings":
      return !block.available || same(block.settings, change.settings)
        ? draft
        : {
            ...draft,
            blocks: draft.blocks.map((one) =>
              one === block ? { ...one, settings: change.settings } : one,
            ),
          };
    case "step": {
      const order = phoneOrder(draft.blocks, draft.narrowOrder).map((one) => one.id);
      const from = order.indexOf(block.id);
      const other = order[from + change.by];
      if (other === undefined) {
        return draft;
      }
      order[from + change.by] = block.id;
      order[from] = other;
      return { ...draft, narrowOrder: order };
    }
  }
}

/** Whether two values of a document are written alike. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const settled = (before: Draft, after: Draft) =>
  same(
    before.blocks.map((one) => one.grid),
    after.blocks.map((one) => one.grid),
  )
    ? before
    : after;

/** A block as a request sends it. */
interface SentBlock {
  id: string;
  type: string;
  grid: StartGrid;
  settings?: Record<string, unknown> | undefined;
}

export interface SentDocument {
  schema: number;
  blocks: SentBlock[];
  narrowOrder: string[];
}

/**
 * The view as it is saved. A block that is not available goes back without settings, and the server
 * keeps the ones it has (docs/api/start.md, "The document a request sends").
 */
export function documentOf(draft: Draft): SentDocument {
  return {
    schema: 1,
    blocks: draft.blocks.map(({ id, type, grid, available, settings }) => ({
      id,
      type,
      grid,
      ...(available ? { settings: settings ?? {} } : {}),
    })),
    narrowOrder: [...draft.narrowOrder],
  };
}

export const isSame = (a: Draft, b: Draft) => same(documentOf(a), documentOf(b));

/**
 * The draft without the blocks the server would refuse as new ones, for saving it over another
 * state of the view: what is not available, or of an unknown kind, can only come from `stored`.
 */
export function savableOver(draft: Draft, stored: Draft, rules: Rules): Draft {
  const kept = draft.blocks.filter(
    (block) =>
      (block.available && typeOf(rules, block.type) !== undefined) ||
      stored.blocks.some((one) => one.id === block.id && one.type === block.type),
  );
  if (kept.length === draft.blocks.length) {
    return draft;
  }
  const ids = new Set(kept.map((block) => block.id));
  return { blocks: compact(kept), narrowOrder: draft.narrowOrder.filter((id) => ids.has(id)) };
}
