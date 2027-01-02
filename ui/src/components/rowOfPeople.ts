/** Someone in an `AvatarRow`, by the key that stays with them. */
export interface Keyed {
  key: string;
}

/**
 * `here` from the start; `new`: came while the row was shown, and slides in; `gone`: left, and
 * fades in its place until it is dropped.
 */
export type Phase = "here" | "new" | "gone";

export interface Placed<T> {
  item: T;
  phase: Phase;
}

/**
 * The row after a change: who is there now in their order, the new ones marked, and who left still
 * in the place they had, so the gap can close.
 */
export function placed<T extends Keyed>(
  before: readonly Placed<T>[],
  now: readonly T[],
): Placed<T>[] {
  const known = new Map(before.map((one) => [one.item.key, one.phase]));
  const next: Placed<T>[] = now.map((item) => {
    const phase = known.get(item.key);
    return { item, phase: phase === undefined || phase === "gone" ? "new" : phase };
  });
  const present = new Set(now.map((item) => item.key));
  before.forEach((one, index) => {
    if (!present.has(one.item.key)) {
      next.splice(Math.min(index, next.length), 0, { item: one.item, phase: "gone" });
    }
  });
  return next;
}
