/**
 * The number of the bucket `value` falls into, counted from `low` in steps of `size`. A value on
 * the border between two buckets belongs to the upper one, also when the division leaves a rest:
 * (0.3 - 0.1) / 0.1 is 1.9999999999999998, yet 0.3 stands at the start of the third bucket.
 */
export function bucketIndex(value: number, low: number, size: number): number {
  const steps = (value - low) / size;
  const near = Math.round(steps);
  // What rounding can move the quotient by: some units in the last place of both numbers.
  const rest = 4 * Number.EPSILON * ((Math.abs(value) + Math.abs(low)) / size + 1);
  return Math.abs(steps - near) <= Math.min(rest, 1e-6) ? near : Math.floor(steps);
}

/** An upper end above `low` for values that are all the same, also where adding one changes nothing. */
export function endAbove(low: number): number {
  return low + Math.max(1, Math.abs(low) * 1e-12);
}
