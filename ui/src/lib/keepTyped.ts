/**
 * A form whose stored values changed under it: what was typed since `base` stays, every other
 * field shows what is stored now, so saving again never brings an old value back.
 */
export function keepTyped<T extends object>(typed: T, base: T, stored: T): T {
  const next = { ...stored };
  for (const field of Object.keys(stored) as (keyof T)[]) {
    if (typed[field] !== base[field]) {
      next[field] = typed[field];
    }
  }
  return next;
}

/**
 * A text field whose stored value changed under it: it follows, unless something else was typed
 * meanwhile.
 */
export function followStored(typed: string, was: string, stored: string): string {
  const text = typed.trim();
  return text === was || text === stored ? stored : typed;
}
