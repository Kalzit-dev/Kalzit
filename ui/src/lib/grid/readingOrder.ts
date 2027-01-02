import type { Placed } from "./gridEngine";

/** Top to bottom, left to right: the order of the page for the keyboard and screen readers. */
export function readingOrder<T extends Placed>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.grid.y - b.grid.y || a.grid.x - b.grid.x);
}

/** The one column of a phone: the items `ids` names in its order, the others in reading order. */
export function phoneOrder<T extends Placed>(items: readonly T[], ids: readonly string[]): T[] {
  const placeOf = (item: T) => {
    const at = ids.indexOf(item.id);
    return at === -1 ? ids.length : at;
  };
  return readingOrder(items).sort((a, b) => placeOf(a) - placeOf(b));
}
