/** What a fold decision knows about a toolbar's row (Toolbar.tsx). */
export interface FoldState {
  /** The width the row has. */
  available: number;
  /** The width its controls take in one line, at the step it is at now. */
  needed: number;
  /** The step it is at now, and the last one there is. */
  level: number;
  last: number;
  /** The width taken at each step so far, as last seen; `needed` is entered for `level`. */
  known: Map<number, number>;
}

/** Laid out widths are fractional; a row this much too wide still fits. */
export const SLACK_PX = 0.5;

/**
 * The step to go to next, one up or down or the same: up while the row is too wide, down as soon
 * as the step before is known to fit, or not known yet. When the controls that show changed (a
 * longer word, a count, a font that arrived), the other steps are forgotten and seen again: a
 * guess for them could send the row up and down without end.
 */
export function nextLevel({ available, needed, level, last, known }: FoldState): number {
  const before = known.get(level);
  if (before !== undefined && before !== needed) {
    known.clear();
  }
  known.set(level, needed);
  if (needed > available + SLACK_PX) {
    return Math.min(level + 1, last);
  }
  if (level > 0 && (known.get(level - 1) ?? 0) <= available + SLACK_PX) {
    return level - 1;
  }
  return level;
}
