import type { RawCounts, RawKind } from "./rawScan";

/**
 * Raw elements outside the kit that stay, each file with its exact counts and its reason; the
 * guard (rawElements.test.ts) and the baseline (scripts/raw-baseline.mjs) leave out just these.
 * For a control that no other screen could share, never for one that has not moved yet. A module
 * of its own, so an exemption is no change of the scan: that would switch off the comparison
 * with main's baseline for every module.
 */
export const RAW_EXEMPT: Readonly<Record<string, { counts: RawCounts; reason: string }>> = {
  "features/datasources/editors/CodeEditor.tsx": {
    counts: { textarea: 1, "role=listbox": 1 },
    reason:
      "The code editor's own text area lies transparent over its colored copy, and its completion list follows the caret.",
  },
};

/** The scan's counts without the exempted elements; one more of them in the same file counts. */
export function withoutExempt(counts: Record<string, RawCounts>): Record<string, RawCounts> {
  const left = Object.entries(counts).map(([module, byKind]) => {
    const exempt = RAW_EXEMPT[module]?.counts ?? {};
    const kinds = (Object.entries(byKind) as [RawKind, number][])
      .map(([kind, count]) => [kind, count - (exempt[kind] ?? 0)] as const)
      .filter(([, count]) => count > 0);
    return [module, Object.fromEntries(kinds) as RawCounts] as const;
  });
  return Object.fromEntries(left.filter(([, byKind]) => Object.keys(byKind).length > 0));
}
