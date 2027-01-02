/**
 * A form after its save came back, field by field: what stayed as it was sent takes the stored
 * value, what was typed while the save ran stays as an unsaved change. The stored values become
 * what the next changes are counted from.
 */
export function keepTyped<T extends object>(current: T, sent: T, stored: T): T {
  const next = { ...stored };
  for (const key of Object.keys(current) as (keyof T)[]) {
    if (!sameValue(current[key], sent[key])) next[key] = current[key];
  }
  return next;
}

/** Whether two values of a form hold the same, whatever object they are. */
export function sameValue(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * A text field whose stored value changed under it: it follows, unless something else was typed
 * meanwhile.
 */
export function followStored(typed: string, was: string, stored: string): string {
  const text = typed.trim();
  return text === was || text === stored ? stored : typed;
}
