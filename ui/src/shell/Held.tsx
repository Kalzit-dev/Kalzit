import type { ReactNode } from "react";

/**
 * A part of a page out of the layout while what stands above it has not found its height yet, so
 * it shows once, in its place, instead of being pushed down. It is mounted all the while: its own
 * data loads next to that of the parts above, not after it. `className` lets a page that sets its
 * parts beside each other where there is room show this one there without waiting.
 */
export function Held({
  until,
  className,
  children,
}: {
  until: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className === undefined ? "held" : `held ${className}`} hidden={!until}>
      {children}
    </div>
  );
}
