import type { ReactNode } from "react";

/**
 * A part of a page out of the layout while what stands above it has not found its height yet, so
 * it shows once, in its place, instead of being pushed down. It is mounted all the while: its own
 * data loads next to that of the parts above, not after it.
 */
export function Held({ until, children }: { until: boolean; children: ReactNode }) {
  return (
    <div className="held" hidden={!until}>
      {children}
    </div>
  );
}
